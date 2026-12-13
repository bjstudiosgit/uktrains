// Fast multi-threaded OpenStreetMap PBF extractor for UK Railway Infrastructure.
// Reads Geofabrik united-kingdom-latest.osm.pbf via libz.so.1 (no external build deps),
// filters active railway track ways, resolves all node coordinates & preserves node IDs
// for topology/connectivity, and writes clean NDJSON + Geofabrik header metadata.

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <dlfcn.h>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace {

using UncompressFn = int (*)(unsigned char* dest, unsigned long* destLen, const unsigned char* source, unsigned long sourceLen);
UncompressFn g_uncompress = nullptr;

bool loadZlib() {
  void* h = dlopen("libz.so.1", RTLD_LAZY);
  if (!h) h = dlopen("libz.so", RTLD_LAZY);
  if (!h) return false;
  g_uncompress = reinterpret_cast<UncompressFn>(dlsym(h, "uncompress"));
  return g_uncompress != nullptr;
}

inline uint64_t readVarint(const uint8_t*& p, const uint8_t* end) {
  uint64_t res = 0;
  unsigned shift = 0;
  while (p < end) {
    uint8_t b = *p++;
    res |= static_cast<uint64_t>(b & 0x7Fu) << shift;
    if ((b & 0x80u) == 0) return res;
    shift += 7;
    if (shift >= 64) break;
  }
  return res;
}

inline int64_t zigzag64(uint64_t v) {
  return static_cast<int64_t>((v >> 1) ^ (~(v & 1ULL) + 1ULL));
}

inline void skipField(uint32_t wireType, const uint8_t*& p, const uint8_t* end) {
  switch (wireType) {
    case 0:
      readVarint(p, end);
      break;
    case 1:
      p = std::min(end, p + 8);
      break;
    case 2: {
      uint64_t len = readVarint(p, end);
      p = std::min(end, p + static_cast<size_t>(std::min<uint64_t>(len, static_cast<uint64_t>(end - p))));
      break;
    }
    case 5:
      p = std::min(end, p + 4);
      break;
    default:
      p = end;
      break;
  }
}

struct BlobIndexEntry {
  uint64_t dataOffset;
  uint32_t dataSize;
  std::string type;
};

struct RawWay {
  int64_t id = 0;
  std::vector<int64_t> refs;
  std::vector<std::pair<std::string, std::string>> tags;
};

struct RelationMeta {
  int64_t id = 0;
  std::string name;
  std::string operatorTag;
  std::string owner;
  std::string network;
  std::string usage;
  std::string route;
  std::vector<int64_t> wayMembers;
};

struct Coord {
  int32_t latE7 = 0;
  int32_t lonE7 = 0;
  bool valid = false;
};

std::string jsonEscape(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 8);
  out.push_back('"');
  for (unsigned char c : s) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\b': out += "\\b"; break;
      case '\f': out += "\\f"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          char buf[8];
          std::snprintf(buf, sizeof(buf), "\\u%04x", c);
          out += buf;
        } else {
          out.push_back(static_cast<char>(c));
        }
    }
  }
  out.push_back('"');
  return out;
}

bool parseBlobHeader(const uint8_t* buf, size_t len, std::string& outType, uint32_t& outDataSize) {
  const uint8_t* p = buf;
  const uint8_t* end = buf + len;
  outType.clear();
  outDataSize = 0;
  while (p < end) {
    uint64_t tag = readVarint(p, end);
    uint32_t field = static_cast<uint32_t>(tag >> 3);
    uint32_t wt = static_cast<uint32_t>(tag & 7);
    if (field == 1 && wt == 2) {
      uint64_t l = readVarint(p, end);
      size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      outType.assign(reinterpret_cast<const char*>(p), sl);
      p += sl;
    } else if (field == 3 && wt == 0) {
      outDataSize = static_cast<uint32_t>(readVarint(p, end));
    } else {
      skipField(wt, p, end);
    }
  }
  return !outType.empty() && outDataSize > 0;
}

bool decompressBlob(const uint8_t* buf, size_t len, std::vector<uint8_t>& outRaw) {
  const uint8_t* p = buf;
  const uint8_t* end = buf + len;
  const uint8_t* rawPtr = nullptr;
  size_t rawLen = 0;
  const uint8_t* zlibPtr = nullptr;
  size_t zlibLen = 0;
  uint32_t rawSize = 0;

  while (p < end) {
    uint64_t tag = readVarint(p, end);
    uint32_t field = static_cast<uint32_t>(tag >> 3);
    uint32_t wt = static_cast<uint32_t>(tag & 7);
    if (field == 1 && wt == 2) {
      uint64_t l = readVarint(p, end);
      rawLen = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      rawPtr = p;
      p += rawLen;
    } else if (field == 2 && wt == 0) {
      rawSize = static_cast<uint32_t>(readVarint(p, end));
    } else if (field == 3 && wt == 2) {
      uint64_t l = readVarint(p, end);
      zlibLen = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      zlibPtr = p;
      p += zlibLen;
    } else {
      skipField(wt, p, end);
    }
  }

  if (rawPtr != nullptr) {
    outRaw.assign(rawPtr, rawPtr + rawLen);
    return true;
  }
  if (zlibPtr != nullptr) {
    unsigned long destLen = rawSize > 0 ? rawSize : static_cast<unsigned long>(zlibLen * 8 + 65536);
    outRaw.resize(destLen);
    int rc = g_uncompress(outRaw.data(), &destLen, zlibPtr, static_cast<unsigned long>(zlibLen));
    if (rc != 0) return false;
    outRaw.resize(destLen);
    return true;
  }
  return false;
}

bool isTrackRailwayValue(const std::string& v) {
  return v == "rail" || v == "light_rail" || v == "subway" || v == "tram" ||
         v == "narrow_gauge" || v == "preserved" || v == "miniature" ||
         v == "funicular" || v == "monorail";
}

bool isRelevantTagKey(const std::string& k) {
  return k == "railway" || k == "usage" || k == "service" || k == "name" ||
         k == "alt_name" || k == "official_name" || k == "loc_name" ||
         k == "ref" || k == "ref:elr" || k == "elr" ||
         k == "gauge" || k == "electrified" || k == "voltage" || k == "frequency" ||
         k == "maxspeed" || k == "tracks" || k == "bridge" || k == "bridge:name" ||
         k == "tunnel" || k == "tunnel:name" || k == "cutting" || k == "embankment" ||
         k == "layer" || k == "operator" || k == "owner" || k == "network" ||
         k == "highspeed" || k == "passenger_lines" || k == "passenger" ||
         k == "freight" || k == "heritage" || k == "tourism" ||
         k == "disused" || k == "abandoned" || k == "razed" || k == "demolished" ||
         k == "construction" || k == "proposed" || k == "route" || k == "type";
}

void parseStringTable(const uint8_t* buf, size_t len, std::vector<std::string>& st) {
  const uint8_t* p = buf;
  const uint8_t* end = buf + len;
  while (p < end) {
    uint64_t tag = readVarint(p, end);
    uint32_t field = static_cast<uint32_t>(tag >> 3);
    uint32_t wt = static_cast<uint32_t>(tag & 7);
    if (field == 1 && wt == 2) {
      uint64_t l = readVarint(p, end);
      size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      st.emplace_back(reinterpret_cast<const char*>(p), sl);
      p += sl;
    } else {
      skipField(wt, p, end);
    }
  }
}

void parseWay(const uint8_t* buf, size_t len, const std::vector<std::string>& st,
              int32_t railwayKeyIdx, std::vector<RawWay>& outWays) {
  const uint8_t* p = buf;
  const uint8_t* end = buf + len;
  int64_t id = 0;
  std::vector<uint32_t> keys;
  std::vector<uint32_t> vals;
  const uint8_t* refsPtr = nullptr;
  size_t refsLen = 0;
  std::vector<int64_t> unpackedRefs;
  bool hasRailwayTag = false;

  while (p < end) {
    uint64_t tag = readVarint(p, end);
    uint32_t field = static_cast<uint32_t>(tag >> 3);
    uint32_t wt = static_cast<uint32_t>(tag & 7);
    if (field == 1 && wt == 0) {
      id = static_cast<int64_t>(readVarint(p, end));
    } else if (field == 2 && wt == 2) {
      uint64_t l = readVarint(p, end);
      const uint8_t* subEnd = std::min(end, p + static_cast<size_t>(l));
      while (p < subEnd) {
        uint32_t k = static_cast<uint32_t>(readVarint(p, subEnd));
        if (static_cast<int32_t>(k) == railwayKeyIdx) hasRailwayTag = true;
        keys.push_back(k);
      }
    } else if (field == 2 && wt == 0) {
      uint32_t k = static_cast<uint32_t>(readVarint(p, end));
      if (static_cast<int32_t>(k) == railwayKeyIdx) hasRailwayTag = true;
      keys.push_back(k);
    } else if (field == 3 && wt == 2) {
      uint64_t l = readVarint(p, end);
      const uint8_t* subEnd = std::min(end, p + static_cast<size_t>(l));
      while (p < subEnd) {
        vals.push_back(static_cast<uint32_t>(readVarint(p, subEnd)));
      }
    } else if (field == 3 && wt == 0) {
      vals.push_back(static_cast<uint32_t>(readVarint(p, end)));
    } else if (field == 8 && wt == 2) {
      uint64_t l = readVarint(p, end);
      refsLen = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      refsPtr = p;
      p += refsLen;
    } else if (field == 8 && wt == 0) {
      unpackedRefs.push_back(zigzag64(readVarint(p, end)));
    } else {
      skipField(wt, p, end);
    }
  }

  if (!hasRailwayTag || keys.size() != vals.size()) return;

  std::string rwVal;
  bool inactive = false;
  for (size_t i = 0; i < keys.size(); ++i) {
    if (keys[i] >= st.size() || vals[i] >= st.size()) continue;
    const std::string& k = st[keys[i]];
    const std::string& v = st[vals[i]];
    if (k == "railway") rwVal = v;
    if ((k == "disused" || k == "abandoned" || k == "razed" || k == "demolished") && v == "yes") {
      inactive = true;
    }
    if (k == "construction" && rwVal == "construction") inactive = true;
  }
  if (inactive || !isTrackRailwayValue(rwVal)) return;

  RawWay w;
  w.id = id;
  if (refsPtr != nullptr) {
    const uint8_t* rp = refsPtr;
    const uint8_t* rend = refsPtr + refsLen;
    int64_t cur = 0;
    while (rp < rend) {
      cur += zigzag64(readVarint(rp, rend));
      w.refs.push_back(cur);
    }
  } else if (!unpackedRefs.empty()) {
    int64_t cur = 0;
    for (int64_t d : unpackedRefs) {
      cur += d;
      w.refs.push_back(cur);
    }
  }
  if (w.refs.size() < 2) return;

  for (size_t i = 0; i < keys.size(); ++i) {
    if (keys[i] >= st.size() || vals[i] >= st.size()) continue;
    const std::string& k = st[keys[i]];
    if (isRelevantTagKey(k)) {
      w.tags.emplace_back(k, st[vals[i]]);
    }
  }
  outWays.push_back(std::move(w));
}

void parseRelation(const uint8_t* buf, size_t len, const std::vector<std::string>& st,
                   int32_t routeKeyIdx, int32_t typeKeyIdx, std::vector<RelationMeta>& outRels) {
  const uint8_t* p = buf;
  const uint8_t* end = buf + len;
  int64_t id = 0;
  std::vector<uint32_t> keys;
  std::vector<uint32_t> vals;
  const uint8_t* memIdsPtr = nullptr;
  size_t memIdsLen = 0;
  const uint8_t* typesPtr = nullptr;
  size_t typesLen = 0;
  bool hasRouteOrType = false;

  while (p < end) {
    uint64_t tag = readVarint(p, end);
    uint32_t field = static_cast<uint32_t>(tag >> 3);
    uint32_t wt = static_cast<uint32_t>(tag & 7);
    if (field == 1 && wt == 0) {
      id = static_cast<int64_t>(readVarint(p, end));
    } else if (field == 2 && wt == 2) {
      uint64_t l = readVarint(p, end);
      const uint8_t* subEnd = std::min(end, p + static_cast<size_t>(l));
      while (p < subEnd) {
        uint32_t k = static_cast<uint32_t>(readVarint(p, subEnd));
        if (static_cast<int32_t>(k) == routeKeyIdx || static_cast<int32_t>(k) == typeKeyIdx) hasRouteOrType = true;
        keys.push_back(k);
      }
    } else if (field == 3 && wt == 2) {
      uint64_t l = readVarint(p, end);
      const uint8_t* subEnd = std::min(end, p + static_cast<size_t>(l));
      while (p < subEnd) {
        vals.push_back(static_cast<uint32_t>(readVarint(p, subEnd)));
      }
    } else if (field == 9 && wt == 2) {
      uint64_t l = readVarint(p, end);
      memIdsLen = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      memIdsPtr = p;
      p += memIdsLen;
    } else if (field == 10 && wt == 2) {
      uint64_t l = readVarint(p, end);
      typesLen = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      typesPtr = p;
      p += typesLen;
    } else {
      skipField(wt, p, end);
    }
  }

  if (!hasRouteOrType || keys.size() != vals.size() || !memIdsPtr || !typesPtr) return;

  RelationMeta rel;
  rel.id = id;
  std::string relType;
  for (size_t i = 0; i < keys.size(); ++i) {
    if (keys[i] >= st.size() || vals[i] >= st.size()) continue;
    const std::string& k = st[keys[i]];
    const std::string& v = st[vals[i]];
    if (k == "type") relType = v;
    else if (k == "route") rel.route = v;
    else if (k == "name" && rel.name.empty()) rel.name = v;
    else if (k == "operator") rel.operatorTag = v;
    else if (k == "owner") rel.owner = v;
    else if (k == "network") rel.network = v;
    else if (k == "usage") rel.usage = v;
  }
  if (relType != "route") return;
  if (rel.route != "railway" && rel.route != "tracks" && rel.route != "train" && rel.route != "light_rail" && rel.route != "subway" && rel.route != "tram") {
    return;
  }

  const uint8_t* mp = memIdsPtr;
  const uint8_t* mend = memIdsPtr + memIdsLen;
  const uint8_t* tp = typesPtr;
  const uint8_t* tend = typesPtr + typesLen;
  int64_t curMem = 0;
  while (mp < mend && tp < tend) {
    curMem += zigzag64(readVarint(mp, mend));
    uint64_t mtype = readVarint(tp, tend);
    if (mtype == 1) { // WAY
      rel.wayMembers.push_back(curMem);
    }
  }
  if (!rel.wayMembers.empty()) {
    outRels.push_back(std::move(rel));
  }
}

void parseDenseNodesCoords(const uint8_t* buf, size_t len,
                           int32_t granularity, int64_t latOffset, int64_t lonOffset,
                           const std::unordered_set<int64_t>& neededNodes,
                           std::unordered_map<int64_t, Coord>& outCoords) {
  const uint8_t* p = buf;
  const uint8_t* end = buf + len;
  const uint8_t* idPtr = nullptr; size_t idLen = 0;
  const uint8_t* latPtr = nullptr; size_t latLen = 0;
  const uint8_t* lonPtr = nullptr; size_t lonLen = 0;

  while (p < end) {
    uint64_t tag = readVarint(p, end);
    uint32_t field = static_cast<uint32_t>(tag >> 3);
    uint32_t wt = static_cast<uint32_t>(tag & 7);
    if (field == 1 && wt == 2) {
      uint64_t l = readVarint(p, end);
      idLen = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      idPtr = p;
      p += idLen;
    } else if (field == 8 && wt == 2) {
      uint64_t l = readVarint(p, end);
      latLen = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      latPtr = p;
      p += latLen;
    } else if (field == 9 && wt == 2) {
      uint64_t l = readVarint(p, end);
      lonLen = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
      lonPtr = p;
      p += lonLen;
    } else {
      skipField(wt, p, end);
    }
  }

  if (!idPtr || !latPtr || !lonPtr) return;

  const uint8_t* ip = idPtr; const uint8_t* iend = idPtr + idLen;
  const uint8_t* lap = latPtr; const uint8_t* laend = latPtr + latLen;
  const uint8_t* lop = lonPtr; const uint8_t* loend = lonPtr + lonLen;

  int64_t id = 0;
  int64_t lat = 0;
  int64_t lon = 0;

  while (ip < iend && lap < laend && lop < loend) {
    id += zigzag64(readVarint(ip, iend));
    lat += zigzag64(readVarint(lap, laend));
    lon += zigzag64(readVarint(lop, loend));
    if (neededNodes.find(id) != neededNodes.end()) {
      double dLat = 1e-9 * static_cast<double>(latOffset + static_cast<int64_t>(granularity) * lat);
      double dLon = 1e-9 * static_cast<double>(lonOffset + static_cast<int64_t>(granularity) * lon);
      outCoords[id] = Coord{
        static_cast<int32_t>(std::llround(dLat * 1e7)),
        static_cast<int32_t>(std::llround(dLon * 1e7)),
        true
      };
    }
  }
}

void parseSingleNodeCoord(const uint8_t* buf, size_t len,
                          int32_t granularity, int64_t latOffset, int64_t lonOffset,
                          const std::unordered_set<int64_t>& neededNodes,
                          std::unordered_map<int64_t, Coord>& outCoords) {
  const uint8_t* p = buf;
  const uint8_t* end = buf + len;
  int64_t id = 0;
  int64_t lat = 0;
  int64_t lon = 0;
  while (p < end) {
    uint64_t tag = readVarint(p, end);
    uint32_t field = static_cast<uint32_t>(tag >> 3);
    uint32_t wt = static_cast<uint32_t>(tag & 7);
    if (field == 1 && wt == 0) {
      id = static_cast<int64_t>(readVarint(p, end));
    } else if (field == 8 && wt == 0) {
      lat = zigzag64(readVarint(p, end));
    } else if (field == 9 && wt == 0) {
      lon = zigzag64(readVarint(p, end));
    } else {
      skipField(wt, p, end);
    }
  }
  if (neededNodes.find(id) != neededNodes.end()) {
    double dLat = 1e-9 * static_cast<double>(latOffset + static_cast<int64_t>(granularity) * lat);
    double dLon = 1e-9 * static_cast<double>(lonOffset + static_cast<int64_t>(granularity) * lon);
    outCoords[id] = Coord{
      static_cast<int32_t>(std::llround(dLat * 1e7)),
      static_cast<int32_t>(std::llround(dLon * 1e7)),
      true
    };
  }
}

} // namespace

int main(int argc, char** argv) {
  if (argc < 3) {
    std::cerr << "Usage: extract_osm_rail <input.osm.pbf> <output_prefix>\n";
    return 1;
  }
  if (!loadZlib()) {
    std::cerr << "Failed to load libz.so.1\n";
    return 1;
  }

  const std::string inputPath = argv[1];
  const std::string outPrefix = argv[2];

  std::ifstream ifs(inputPath, std::ios::binary | std::ios::ate);
  if (!ifs) {
    std::cerr << "Failed to open PBF: " << inputPath << "\n";
    return 1;
  }
  const uint64_t fileSize = static_cast<uint64_t>(ifs.tellg());
  ifs.seekg(0);

  // 1. Index all PBF blobs quickly
  std::vector<BlobIndexEntry> blobs;
  blobs.reserve(40000);
  int64_t osmReplTs = 0;
  std::string osmSource;

  std::vector<uint8_t> scratch;
  while (static_cast<uint64_t>(ifs.tellg()) + 4 <= fileSize) {
    uint8_t lenBytes[4];
    ifs.read(reinterpret_cast<char*>(lenBytes), 4);
    uint32_t headerSize = (static_cast<uint32_t>(lenBytes[0]) << 24) |
                          (static_cast<uint32_t>(lenBytes[1]) << 16) |
                          (static_cast<uint32_t>(lenBytes[2]) << 8) |
                          static_cast<uint32_t>(lenBytes[3]);
    if (headerSize == 0 || headerSize > 65536) {
      std::cerr << "Invalid PBF BlobHeader size: " << headerSize << "\n";
      return 1;
    }
    scratch.resize(headerSize);
    ifs.read(reinterpret_cast<char*>(scratch.data()), headerSize);
    std::string btype;
    uint32_t dsize = 0;
    if (!parseBlobHeader(scratch.data(), headerSize, btype, dsize)) {
      std::cerr << "Corrupt BlobHeader\n";
      return 1;
    }
    uint64_t dataOff = static_cast<uint64_t>(ifs.tellg());
    if (btype == "OSMHeader") {
      std::vector<uint8_t> comp(dsize), raw;
      ifs.read(reinterpret_cast<char*>(comp.data()), dsize);
      if (decompressBlob(comp.data(), dsize, raw)) {
        const uint8_t* p = raw.data();
        const uint8_t* end = p + raw.size();
        while (p < end) {
          uint64_t tag = readVarint(p, end);
          uint32_t f = static_cast<uint32_t>(tag >> 3);
          uint32_t wt = static_cast<uint32_t>(tag & 7);
          if (f == 16 && wt == 2) {
            uint64_t l = readVarint(p, end);
            osmSource.assign(reinterpret_cast<const char*>(p), static_cast<size_t>(l));
            p += l;
          } else if (f == 32 && wt == 0) {
            osmReplTs = static_cast<int64_t>(readVarint(p, end));
          } else {
            skipField(wt, p, end);
          }
        }
      }
    } else {
      blobs.push_back(BlobIndexEntry{dataOff, dsize, btype});
      ifs.seekg(static_cast<std::streamoff>(dsize), std::ios::cur);
    }
  }
  ifs.close();

  std::cerr << "Indexed " << blobs.size() << " OSMData blobs (replication_ts=" << osmReplTs << ")\n";

  // 2. Pass 1: Parallel extraction of all active railway ways + route relations
  unsigned numThreads = std::min<unsigned>(8, std::max<unsigned>(2, std::thread::hardware_concurrency()));
  std::atomic<size_t> nextIdx{0};
  std::vector<std::vector<RawWay>> threadWays(numThreads);
  std::vector<std::vector<RelationMeta>> threadRels(numThreads);
  std::vector<std::vector<size_t>> threadNodeBlobs(numThreads);

  auto pass1Worker = [&](unsigned tid) {
    std::ifstream f(inputPath, std::ios::binary);
    std::vector<uint8_t> comp, raw;
    std::vector<std::string> st;
    while (true) {
      size_t idx = nextIdx.fetch_add(1);
      if (idx >= blobs.size()) break;
      const auto& b = blobs[idx];
      if (b.type != "OSMData") continue;
      comp.resize(b.dataSize);
      f.seekg(static_cast<std::streamoff>(b.dataOffset));
      f.read(reinterpret_cast<char*>(comp.data()), b.dataSize);
      if (!decompressBlob(comp.data(), b.dataSize, raw)) continue;

      st.clear();
      const uint8_t* p = raw.data();
      const uint8_t* end = p + raw.size();
      std::vector<std::pair<const uint8_t*, size_t>> groups;
      bool hasNodes = false;

      while (p < end) {
        uint64_t tag = readVarint(p, end);
        uint32_t field = static_cast<uint32_t>(tag >> 3);
        uint32_t wt = static_cast<uint32_t>(tag & 7);
        if (field == 1 && wt == 2) {
          uint64_t l = readVarint(p, end);
          size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
          parseStringTable(p, sl, st);
          p += sl;
        } else if (field == 2 && wt == 2) {
          uint64_t l = readVarint(p, end);
          size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
          groups.emplace_back(p, sl);
          p += sl;
        } else {
          skipField(wt, p, end);
        }
      }

      int32_t railwayIdx = -1, routeIdx = -1, typeIdx = -1;
      for (size_t i = 0; i < st.size(); ++i) {
        if (st[i] == "railway") railwayIdx = static_cast<int32_t>(i);
        else if (st[i] == "route") routeIdx = static_cast<int32_t>(i);
        else if (st[i] == "type") typeIdx = static_cast<int32_t>(i);
      }

      for (const auto& g : groups) {
        const uint8_t* gp = g.first;
        const uint8_t* gend = gp + g.second;
        while (gp < gend) {
          uint64_t tag = readVarint(gp, gend);
          uint32_t field = static_cast<uint32_t>(tag >> 3);
          uint32_t wt = static_cast<uint32_t>(tag & 7);
          if ((field == 1 || field == 2) && wt == 2) {
            hasNodes = true;
            skipField(wt, gp, gend);
          } else if (field == 3 && wt == 2) {
            uint64_t l = readVarint(gp, gend);
            size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(gend - gp)));
            if (railwayIdx >= 0) {
              parseWay(gp, sl, st, railwayIdx, threadWays[tid]);
            }
            gp += sl;
          } else if (field == 4 && wt == 2) {
            uint64_t l = readVarint(gp, gend);
            size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(gend - gp)));
            if (routeIdx >= 0 && typeIdx >= 0) {
              parseRelation(gp, sl, st, routeIdx, typeIdx, threadRels[tid]);
            }
            gp += sl;
          } else {
            skipField(wt, gp, gend);
          }
        }
      }

      if (hasNodes) threadNodeBlobs[tid].push_back(idx);
    }
  };

  {
    std::vector<std::thread> pool;
    for (unsigned t = 0; t < numThreads; ++t) pool.emplace_back(pass1Worker, t);
    for (auto& th : pool) th.join();
  }

  std::vector<RawWay> allWays;
  std::vector<size_t> nodeBlobIndices;
  for (unsigned t = 0; t < numThreads; ++t) {
    for (auto& w : threadWays[t]) allWays.push_back(std::move(w));
    for (size_t bi : threadNodeBlobs[t]) nodeBlobIndices.push_back(bi);
  }
  std::unordered_map<int64_t, RelationMeta> relByWayId;
  for (unsigned t = 0; t < numThreads; ++t) {
    for (auto& rel : threadRels[t]) {
      for (int64_t wid : rel.wayMembers) {
        if (relByWayId.find(wid) == relByWayId.end()) {
          relByWayId[wid] = rel; // copy lightweight metadata for route name/operator fallback attribution
        }
      }
    }
  }

  std::unordered_set<int64_t> neededNodes;
  neededNodes.reserve(allWays.size() * 12);
  for (const auto& w : allWays) {
    for (int64_t r : w.refs) neededNodes.insert(r);
  }

  std::cerr << "Pass 1 complete: " << allWays.size() << " active railway ways, "
            << neededNodes.size() << " unique nodes across " << nodeBlobIndices.size() << " node blobs\n";

  // 3. Pass 2: Parallel resolution of needed node coordinates
  nextIdx.store(0);
  std::vector<std::unordered_map<int64_t, Coord>> threadCoords(numThreads);
  auto pass2Worker = [&](unsigned tid) {
    std::ifstream f(inputPath, std::ios::binary);
    std::vector<uint8_t> comp, raw;
    while (true) {
      size_t listIdx = nextIdx.fetch_add(1);
      if (listIdx >= nodeBlobIndices.size()) break;
      const auto& b = blobs[nodeBlobIndices[listIdx]];
      comp.resize(b.dataSize);
      f.seekg(static_cast<std::streamoff>(b.dataOffset));
      f.read(reinterpret_cast<char*>(comp.data()), b.dataSize);
      if (!decompressBlob(comp.data(), b.dataSize, raw)) continue;

      const uint8_t* p = raw.data();
      const uint8_t* end = p + raw.size();
      int32_t granularity = 100;
      int64_t latOffset = 0;
      int64_t lonOffset = 0;
      std::vector<std::pair<const uint8_t*, size_t>> groups;

      while (p < end) {
        uint64_t tag = readVarint(p, end);
        uint32_t field = static_cast<uint32_t>(tag >> 3);
        uint32_t wt = static_cast<uint32_t>(tag & 7);
        if (field == 2 && wt == 2) {
          uint64_t l = readVarint(p, end);
          size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(end - p)));
          groups.emplace_back(p, sl);
          p += sl;
        } else if (field == 17 && wt == 0) {
          granularity = static_cast<int32_t>(readVarint(p, end));
        } else if (field == 19 && wt == 0) {
          latOffset = static_cast<int64_t>(readVarint(p, end));
        } else if (field == 20 && wt == 0) {
          lonOffset = static_cast<int64_t>(readVarint(p, end));
        } else {
          skipField(wt, p, end);
        }
      }

      for (const auto& g : groups) {
        const uint8_t* gp = g.first;
        const uint8_t* gend = gp + g.second;
        while (gp < gend) {
          uint64_t tag = readVarint(gp, gend);
          uint32_t field = static_cast<uint32_t>(tag >> 3);
          uint32_t wt = static_cast<uint32_t>(tag & 7);
          if (field == 1 && wt == 2) {
            uint64_t l = readVarint(gp, gend);
            size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(gend - gp)));
            parseSingleNodeCoord(gp, sl, granularity, latOffset, lonOffset, neededNodes, threadCoords[tid]);
            gp += sl;
          } else if (field == 2 && wt == 2) {
            uint64_t l = readVarint(gp, gend);
            size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(gend - gp)));
            parseDenseNodesCoords(gp, sl, granularity, latOffset, lonOffset, neededNodes, threadCoords[tid]);
            gp += sl;
          } else {
            skipField(wt, gp, gend);
          }
        }
      }
    }
  };

  {
    std::vector<std::thread> pool;
    for (unsigned t = 0; t < numThreads; ++t) pool.emplace_back(pass2Worker, t);
    for (auto& th : pool) th.join();
  }

  std::unordered_map<int64_t, Coord> coordsById;
  coordsById.reserve(neededNodes.size());
  for (unsigned t = 0; t < numThreads; ++t) {
    for (const auto& kv : threadCoords[t]) {
      coordsById[kv.first] = kv.second;
    }
    threadCoords[t].clear();
  }

  std::cerr << "Pass 2 complete: resolved " << coordsById.size() << " / " << neededNodes.size() << " nodes\n";

  // 4. Write NDJSON ways + meta JSON
  std::ofstream metaOut(outPrefix + ".meta.json");
  metaOut << "{\n"
          << "  \"osmReplicationTimestamp\": " << osmReplTs << ",\n"
          << "  \"sourceTag\": " << jsonEscape(osmSource) << ",\n"
          << "  \"waysExtracted\": " << allWays.size() << ",\n"
          << "  \"uniqueNodesReferenced\": " << neededNodes.size() << ",\n"
          << "  \"uniqueNodesResolved\": " << coordsById.size() << "\n"
          << "}\n";
  metaOut.close();

  std::ofstream waysOut(outPrefix + ".ways.ndjson");
  size_t droppedMissingNodes = 0;
  for (const auto& w : allWays) {
    bool ok = true;
    for (int64_t r : w.refs) {
      if (coordsById.find(r) == coordsById.end()) {
        ok = false;
        break;
      }
    }
    if (!ok) {
      droppedMissingNodes++;
      continue;
    }
    waysOut << "{\"id\":" << w.id << ",\"tags\":{";
    for (size_t i = 0; i < w.tags.size(); ++i) {
      if (i > 0) waysOut << ',';
      waysOut << jsonEscape(w.tags[i].first) << ':' << jsonEscape(w.tags[i].second);
    }
    waysOut << "}";
    auto relIt = relByWayId.find(w.id);
    if (relIt != relByWayId.end()) {
      const auto& rel = relIt->second;
      waysOut << ",\"rel\":{\"id\":" << rel.id;
      if (!rel.name.empty()) waysOut << ",\"name\":" << jsonEscape(rel.name);
      if (!rel.operatorTag.empty()) waysOut << ",\"operator\":" << jsonEscape(rel.operatorTag);
      if (!rel.owner.empty()) waysOut << ",\"owner\":" << jsonEscape(rel.owner);
      if (!rel.network.empty()) waysOut << ",\"network\":" << jsonEscape(rel.network);
      waysOut << "}";
    }
    waysOut << ",\"refs\":[";
    for (size_t i = 0; i < w.refs.size(); ++i) {
      if (i > 0) waysOut << ',';
      waysOut << w.refs[i];
    }
    waysOut << "],\"coords\":[";
    for (size_t i = 0; i < w.refs.size(); ++i) {
      const Coord& c = coordsById[w.refs[i]];
      if (i > 0) waysOut << ',';
      waysOut << '[' << std::fixed << std::setprecision(7)
              << (static_cast<double>(c.latE7) / 1e7) << ','
              << (static_cast<double>(c.lonE7) / 1e7) << ']';
    }
    waysOut << "]}\n";
  }
  waysOut.close();
  std::cerr << "Wrote NDJSON (" << (allWays.size() - droppedMissingNodes)
            << " ways, droppedMissingNodes=" << droppedMissingNodes << ")\n";
  return 0;
}
