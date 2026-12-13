// High-performance, low-memory incremental OpenStreetMap PBF extractor & spatial tiler
// for the entire United Kingdom Road Network (Geofabrik UK Regional & National Extracts).
//
// Two-stage architecture designed to stay strictly within container memory/tmpfs budgets:
//   Stage 1 (--extract):
//     extract_osm_roads --extract <input.osm.pbf> <country_grid.bin> <ni_only:0|1> <out_region.bin.gz>
//     Extracts all genuine OSM road ways from a single Geofabrik regional/national PBF,
//     resolves 1e-7 deg coordinates using galloping DenseNodes search, computes exact Haversine
//     geodesic lengths, classifies by official UK road references (M/A(M)/A/B) + highway tags,
//     assigns England/Scotland/Wales/Northern Ireland via ONS/NISRA country raster grid, and
//     writes a compact gzipped binary file (~1-12 MB). The raw PBF can be deleted immediately.
//
//   Stage 2 (--merge):
//     extract_osm_roads --merge <regions_dir> <cache_dir> <out_public_dir>
//     Streams all regional .bin.gz files, deduplicates cross-border ways by OSM Way ID,
//     computes exact national/country/class segment counts, lengths, unique nodes, and
//     junction node counts, and writes compact delta-encoded v2 JSON gzipped bundles:
//       - public/data/uk-roads/manifest.json.gz (& manifest.json)
//       - public/data/uk-roads/overview-{motorways,a_roads,b_roads,minor_roads}.json.gz
//       - public/data/uk-roads/tiles/<cls>/<latIdx>_<lngIdx>.json.gz

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <dirent.h>
#include <dlfcn.h>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <map>
#include <mutex>
#include <set>
#include <sstream>
#include <string>
#include <sys/stat.h>
#include <thread>
#include <tuple>
#include <utility>
#include <vector>

namespace {

using UncompressFn = int (*)(unsigned char* dest, unsigned long* destLen, const unsigned char* source, unsigned long sourceLen);
using GzOpenFn = void* (*)(const char* path, const char* mode);
using GzReadFn = int (*)(void* file, void* buf, unsigned len);
using GzWriteFn = int (*)(void* file, const void* buf, unsigned len);
using GzCloseFn = int (*)(void* file);

UncompressFn g_uncompress = nullptr;
GzOpenFn g_gzopen = nullptr;
GzReadFn g_gzread = nullptr;
GzWriteFn g_gzwrite = nullptr;
GzCloseFn g_gzclose = nullptr;

bool loadZlib() {
  void* h = dlopen("libz.so.1", RTLD_LAZY);
  if (!h) h = dlopen("libz.so", RTLD_LAZY);
  if (!h) return false;
  g_uncompress = reinterpret_cast<UncompressFn>(dlsym(h, "uncompress"));
  g_gzopen = reinterpret_cast<GzOpenFn>(dlsym(h, "gzopen"));
  g_gzread = reinterpret_cast<GzReadFn>(dlsym(h, "gzread"));
  g_gzwrite = reinterpret_cast<GzWriteFn>(dlsym(h, "gzwrite"));
  g_gzclose = reinterpret_cast<GzCloseFn>(dlsym(h, "gzclose"));
  return g_uncompress && g_gzopen && g_gzread && g_gzwrite && g_gzclose;
}

bool writeGzipFile(const std::string& path, const std::string& content, const char* mode = "wb6") {
  void* gz = g_gzopen(path.c_str(), mode);
  if (!gz) return false;
  size_t off = 0;
  while (off < content.size()) {
    unsigned chunk = static_cast<unsigned>(std::min<size_t>(content.size() - off, 1u << 24));
    int written = g_gzwrite(gz, content.data() + off, chunk);
    if (written <= 0) {
      g_gzclose(gz);
      return false;
    }
    off += static_cast<size_t>(written);
  }
  g_gzclose(gz);
  return true;
}

bool gzWriteExact(void* gz, const void* data, size_t len) {
  const uint8_t* ptr = static_cast<const uint8_t*>(data);
  size_t off = 0;
  while (off < len) {
    unsigned chunk = static_cast<unsigned>(std::min<size_t>(len - off, 1u << 22));
    int w = g_gzwrite(gz, ptr + off, chunk);
    if (w <= 0) return false;
    off += static_cast<size_t>(w);
  }
  return true;
}

bool gzReadExact(void* gz, void* data, size_t len) {
  uint8_t* ptr = static_cast<uint8_t*>(data);
  size_t off = 0;
  while (off < len) {
    unsigned chunk = static_cast<unsigned>(std::min<size_t>(len - off, 1u << 22));
    int r = g_gzread(gz, ptr + off, chunk);
    if (r <= 0) return false;
    off += static_cast<size_t>(r);
  }
  return true;
}

static const char* HW_NAMES[13] = {
  "motorway",
  "motorway_link",
  "trunk",
  "trunk_link",
  "primary",
  "primary_link",
  "secondary",
  "secondary_link",
  "tertiary",
  "tertiary_link",
  "unclassified",
  "residential",
  "living_street"
};

int highwayValueToCode(const std::string& v) {
  for (int i = 0; i < 13; ++i) {
    if (v == HW_NAMES[i]) return i;
  }
  return -1;
}

static const char* COUNTRY_NAMES[4] = {"England", "Scotland", "Wales", "Northern Ireland"};
static const char* CLASS_NAMES[4] = {"motorways", "a_roads", "b_roads", "minor_roads"};

// Country grid dimensions: lat [49.5, 61.5] step 0.01 (1200 rows), lng [-9.0, 2.5] step 0.01 (1150 cols)
constexpr double GRID_MIN_LAT = 49.5;
constexpr double GRID_MIN_LNG = -9.0;
constexpr double GRID_STEP = 0.01;
constexpr int GRID_ROWS = 1200;
constexpr int GRID_COLS = 1150;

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
    case 0: readVarint(p, end); break;
    case 1: p = std::min(end, p + 8); break;
    case 2: {
      uint64_t len = readVarint(p, end);
      p = std::min(end, p + static_cast<size_t>(std::min<uint64_t>(len, static_cast<uint64_t>(end - p))));
      break;
    }
    case 5: p = std::min(end, p + 4); break;
    default: p = end; break;
  }
}

void appendJsonEscaped(std::string& out, const std::string& s) {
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
}

std::string jsonEscape(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 4);
  appendJsonEscaped(out, s);
  return out;
}

struct BlobIndexEntry {
  uint64_t dataOffset;
  uint32_t dataSize;
  std::string type;
};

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

int classifyByRefToken(const std::string& refStr) {
  if (refStr.empty()) return -1;
  if (refStr.find("(M)") != std::string::npos || refStr.find("(m)") != std::string::npos) {
    return 0;
  }
  int best = -1;
  size_t n = refStr.size();
  size_t i = 0;
  while (i < n) {
    while (i < n && (std::isspace(static_cast<unsigned char>(refStr[i])) || refStr[i] == ';' || refStr[i] == '/' || refStr[i] == ',' || refStr[i] == '-')) {
      i++;
    }
    if (i >= n) break;
    char lead = static_cast<char>(std::toupper(static_cast<unsigned char>(refStr[i])));
    if ((lead == 'M' || lead == 'A' || lead == 'B') && (i + 1 < n) && std::isdigit(static_cast<unsigned char>(refStr[i + 1]))) {
      if (lead == 'M') return 0;
      if (lead == 'A' && (best == -1 || best > 1)) best = 1;
      if (lead == 'B' && best == -1) best = 2;
    }
    while (i < n && !std::isspace(static_cast<unsigned char>(refStr[i])) && refStr[i] != ';' && refStr[i] != '/' && refStr[i] != ',') {
      i++;
    }
  }
  return best;
}

uint8_t classifyUkRoadWay(uint8_t hwCode, const std::string& ref) {
  int refCls = classifyByRefToken(ref);
  if (hwCode == 0 || hwCode == 1 || refCls == 0) return 0; // motorways + slip roads + A(M)
  if (refCls == 1) return 1;                               // A-road by official ref
  if (refCls == 2) return 2;                               // B-road by official ref
  if (hwCode >= 2 && hwCode <= 5) return 1;                // trunk / primary (+ links)
  if (hwCode == 6 || hwCode == 7) return 2;                // secondary (+ link)
  return 3;                                                // minor roads & residential streets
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

struct ExtractedWayRecord {
  int64_t id = 0;
  uint8_t cls = 3;
  uint8_t hwCode = 11;
  std::string ref;
  std::string name;
  std::string maxspeed;
  std::string lanes;
  std::string oneway;
  std::string surface;
  std::string bridge;
  std::string tunnel;
  std::string operatorTag;
  std::vector<int64_t> refs;
};

struct ResolvedWayRecord {
  int64_t id = 0;
  uint8_t cls = 3;
  uint8_t hwCode = 11;
  uint8_t countryIdx = 0;
  uint32_t lengthM = 0;
  uint16_t origNodeCount = 0;
  std::string ref;
  std::string name;
  std::string maxspeed;
  std::string lanes;
  std::string oneway;
  std::string surface;
  std::string bridge;
  std::string tunnel;
  std::string operatorTag;
  std::vector<std::pair<int32_t, int32_t>> coordsE5; // (latE5, lngE5)
};

void writeStrU16(void* gz, const std::string& s) {
  uint16_t len = static_cast<uint16_t>(std::min<size_t>(s.size(), 65535));
  gzWriteExact(gz, &len, sizeof(len));
  if (len > 0) gzWriteExact(gz, s.data(), len);
}

bool readStrU16(void* gz, std::string& out) {
  uint16_t len = 0;
  if (!gzReadExact(gz, &len, sizeof(len))) return false;
  out.resize(len);
  if (len > 0 && !gzReadExact(gz, &out[0], len)) return false;
  return true;
}

bool writeResolvedWayGz(void* gz, const ResolvedWayRecord& w) {
  uint16_t tagMask = 0;
  if (!w.ref.empty()) tagMask |= (1u << 0);
  if (!w.name.empty()) tagMask |= (1u << 1);
  if (!w.maxspeed.empty()) tagMask |= (1u << 2);
  if (!w.lanes.empty()) tagMask |= (1u << 3);
  if (!w.oneway.empty()) tagMask |= (1u << 4);
  if (!w.surface.empty()) tagMask |= (1u << 5);
  if (!w.bridge.empty()) tagMask |= (1u << 6);
  if (!w.tunnel.empty()) tagMask |= (1u << 7);
  if (!w.operatorTag.empty()) tagMask |= (1u << 8);

  if (!gzWriteExact(gz, &w.id, sizeof(w.id))) return false;
  uint8_t meta[3] = {w.cls, w.hwCode, w.countryIdx};
  if (!gzWriteExact(gz, meta, 3)) return false;
  if (!gzWriteExact(gz, &w.lengthM, sizeof(w.lengthM))) return false;
  if (!gzWriteExact(gz, &w.origNodeCount, sizeof(w.origNodeCount))) return false;
  if (!gzWriteExact(gz, &tagMask, sizeof(tagMask))) return false;

  if (tagMask & (1u << 0)) writeStrU16(gz, w.ref);
  if (tagMask & (1u << 1)) writeStrU16(gz, w.name);
  if (tagMask & (1u << 2)) writeStrU16(gz, w.maxspeed);
  if (tagMask & (1u << 3)) writeStrU16(gz, w.lanes);
  if (tagMask & (1u << 4)) writeStrU16(gz, w.oneway);
  if (tagMask & (1u << 5)) writeStrU16(gz, w.surface);
  if (tagMask & (1u << 6)) writeStrU16(gz, w.bridge);
  if (tagMask & (1u << 7)) writeStrU16(gz, w.tunnel);
  if (tagMask & (1u << 8)) writeStrU16(gz, w.operatorTag);

  uint16_t nPts = static_cast<uint16_t>(std::min<size_t>(w.coordsE5.size(), 65535));
  if (!gzWriteExact(gz, &nPts, sizeof(nPts))) return false;
  if (nPts > 0) {
    if (!gzWriteExact(gz, w.coordsE5.data(), static_cast<size_t>(nPts) * sizeof(std::pair<int32_t, int32_t>))) return false;
  }
  return true;
}

bool readResolvedWayGz(void* gz, ResolvedWayRecord& w) {
  if (!gzReadExact(gz, &w.id, sizeof(w.id))) return false;
  uint8_t meta[3];
  if (!gzReadExact(gz, meta, 3)) return false;
  w.cls = meta[0];
  w.hwCode = meta[1];
  w.countryIdx = meta[2];
  if (!gzReadExact(gz, &w.lengthM, sizeof(w.lengthM))) return false;
  if (!gzReadExact(gz, &w.origNodeCount, sizeof(w.origNodeCount))) return false;
  uint16_t tagMask = 0;
  if (!gzReadExact(gz, &tagMask, sizeof(tagMask))) return false;

  w.ref.clear(); w.name.clear(); w.maxspeed.clear(); w.lanes.clear();
  w.oneway.clear(); w.surface.clear(); w.bridge.clear(); w.tunnel.clear(); w.operatorTag.clear();
  if ((tagMask & (1u << 0)) && !readStrU16(gz, w.ref)) return false;
  if ((tagMask & (1u << 1)) && !readStrU16(gz, w.name)) return false;
  if ((tagMask & (1u << 2)) && !readStrU16(gz, w.maxspeed)) return false;
  if ((tagMask & (1u << 3)) && !readStrU16(gz, w.lanes)) return false;
  if ((tagMask & (1u << 4)) && !readStrU16(gz, w.oneway)) return false;
  if ((tagMask & (1u << 5)) && !readStrU16(gz, w.surface)) return false;
  if ((tagMask & (1u << 6)) && !readStrU16(gz, w.bridge)) return false;
  if ((tagMask & (1u << 7)) && !readStrU16(gz, w.tunnel)) return false;
  if ((tagMask & (1u << 8)) && !readStrU16(gz, w.operatorTag)) return false;

  uint16_t nPts = 0;
  if (!gzReadExact(gz, &nPts, sizeof(nPts))) return false;
  w.coordsE5.resize(nPts);
  if (nPts > 0) {
    if (!gzReadExact(gz, w.coordsE5.data(), static_cast<size_t>(nPts) * sizeof(std::pair<int32_t, int32_t>))) return false;
  }
  return true;
}

inline uint64_t packLatLon(int32_t latE7, int32_t lonE7) {
  return (static_cast<uint64_t>(static_cast<uint32_t>(latE7)) << 32) |
         static_cast<uint64_t>(static_cast<uint32_t>(lonE7));
}

inline void unpackLatLon(uint64_t packed, int32_t& latE7, int32_t& lonE7) {
  latE7 = static_cast<int32_t>(static_cast<uint32_t>(packed >> 32));
  lonE7 = static_cast<int32_t>(static_cast<uint32_t>(packed & 0xFFFFFFFFULL));
}

void parseWayIntoVector(const uint8_t* buf, size_t len, const std::vector<std::string>& st,
                        int32_t highwayKeyIdx, std::vector<ExtractedWayRecord>& outWays,
                        std::vector<int64_t>& outNodeIds, size_t& nextDedupeThreshold) {
  const uint8_t* p = buf;
  const uint8_t* end = buf + len;
  int64_t id = 0;
  std::vector<uint32_t> keys;
  std::vector<uint32_t> vals;
  const uint8_t* refsPtr = nullptr;
  size_t refsLen = 0;
  std::vector<int64_t> unpackedRefs;
  bool hasHighwayTag = false;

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
        if (static_cast<int32_t>(k) == highwayKeyIdx) hasHighwayTag = true;
        keys.push_back(k);
      }
    } else if (field == 2 && wt == 0) {
      uint32_t k = static_cast<uint32_t>(readVarint(p, end));
      if (static_cast<int32_t>(k) == highwayKeyIdx) hasHighwayTag = true;
      keys.push_back(k);
    } else if (field == 3 && wt == 2) {
      uint64_t l = readVarint(p, end);
      const uint8_t* subEnd = std::min(end, p + static_cast<size_t>(l));
      while (p < subEnd) vals.push_back(static_cast<uint32_t>(readVarint(p, subEnd)));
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

  if (!hasHighwayTag || keys.size() != vals.size()) return;

  ExtractedWayRecord w;
  w.id = id;
  int hwCode = -1;
  std::string natRef, officialRef, altName;
  bool inactive = false;
  bool isAreaOnly = false;

  for (size_t i = 0; i < keys.size(); ++i) {
    if (keys[i] >= st.size() || vals[i] >= st.size()) continue;
    const std::string& k = st[keys[i]];
    const std::string& v = st[vals[i]];
    if (k == "highway") hwCode = highwayValueToCode(v);
    else if (k == "ref") w.ref = v;
    else if (k == "nat_ref") natRef = v;
    else if (k == "official_ref" || k == "reg_ref" || k == "int_ref") officialRef = v;
    else if (k == "name") w.name = v;
    else if (k == "alt_name" || k == "official_name") altName = v;
    else if (k == "maxspeed") w.maxspeed = v;
    else if (k == "lanes") w.lanes = v;
    else if (k == "oneway") w.oneway = v;
    else if (k == "surface") w.surface = v;
    else if (k == "bridge" && v != "no") w.bridge = v;
    else if (k == "tunnel" && v != "no") w.tunnel = v;
    else if (k == "operator") w.operatorTag = v;
    else if (k == "area" && v == "yes") isAreaOnly = true;
    else if ((k == "disused" || k == "abandoned" || k == "razed" || k == "demolished" || k == "proposed" || k == "construction") && v == "yes") {
      inactive = true;
    }
  }

  if (inactive || isAreaOnly || hwCode < 0) return;
  w.hwCode = static_cast<uint8_t>(hwCode);
  if (w.ref.empty()) {
    if (!natRef.empty()) w.ref = natRef;
    else if (!officialRef.empty()) w.ref = officialRef;
  }
  if (w.name.empty() && !altName.empty()) w.name = altName;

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

  w.cls = classifyUkRoadWay(w.hwCode, w.ref);
  for (int64_t r : w.refs) outNodeIds.push_back(r);
  if (outNodeIds.size() >= nextDedupeThreshold) {
    std::sort(outNodeIds.begin(), outNodeIds.end());
    outNodeIds.erase(std::unique(outNodeIds.begin(), outNodeIds.end()), outNodeIds.end());
    nextDedupeThreshold = outNodeIds.size() + 4000000;
  }
  outWays.push_back(std::move(w));
}

// Fast monotonic galloping search for DenseNodes (sorted ascending by OSM node ID inside Geofabrik PBFs)
void parseDenseNodesCoords(const uint8_t* buf, size_t len,
                           int32_t granularity, int64_t latOffset, int64_t lonOffset,
                           const std::vector<int64_t>& sortedNodeIds,
                           std::vector<uint64_t>& nodeCoords) {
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

  if (!idPtr || !latPtr || !lonPtr || sortedNodeIds.empty()) return;

  const uint8_t* ip = idPtr; const uint8_t* iend = idPtr + idLen;
  const uint8_t* lap = latPtr; const uint8_t* laend = latPtr + latLen;
  const uint8_t* lop = lonPtr; const uint8_t* loend = lonPtr + lonLen;

  int64_t id = 0, lat = 0, lon = 0;
  const size_t nNodes = sortedNodeIds.size();
  const int64_t* idsData = sortedNodeIds.data();
  size_t cursor = 0;
  int64_t prevId = INT64_MIN;

  while (ip < iend && lap < laend && lop < loend) {
    id += zigzag64(readVarint(ip, iend));
    lat += zigzag64(readVarint(lap, laend));
    lon += zigzag64(readVarint(lop, loend));

    if (id < prevId) {
      cursor = 0;
    }
    prevId = id;

    if (cursor < nNodes && idsData[cursor] < id) {
      size_t step = 1;
      while (cursor + step < nNodes && idsData[cursor + step] < id) {
        cursor += step;
        step <<= 1;
      }
      size_t lo = cursor;
      size_t hi = std::min(nNodes, cursor + step + 1);
      while (lo < hi) {
        size_t mid = lo + ((hi - lo) >> 1);
        if (idsData[mid] < id) lo = mid + 1;
        else hi = mid;
      }
      cursor = lo;
    }

    if (cursor < nNodes && idsData[cursor] == id) {
      double dLat = 1e-9 * static_cast<double>(latOffset + static_cast<int64_t>(granularity) * lat);
      double dLon = 1e-9 * static_cast<double>(lonOffset + static_cast<int64_t>(granularity) * lon);
      int32_t latE7 = static_cast<int32_t>(std::llround(dLat * 1e7));
      int32_t lonE7 = static_cast<int32_t>(std::llround(dLon * 1e7));
      nodeCoords[cursor] = packLatLon(latE7, lonE7);
      cursor++;
    }
  }
}

void parseSingleNodeCoord(const uint8_t* buf, size_t len,
                          int32_t granularity, int64_t latOffset, int64_t lonOffset,
                          const std::vector<int64_t>& sortedNodeIds,
                          std::vector<uint64_t>& nodeCoords) {
  const uint8_t* p = buf;
  const uint8_t* end = buf + len;
  int64_t id = 0, lat = 0, lon = 0;
  while (p < end) {
    uint64_t tag = readVarint(p, end);
    uint32_t field = static_cast<uint32_t>(tag >> 3);
    uint32_t wt = static_cast<uint32_t>(tag & 7);
    if (field == 1 && wt == 0) id = static_cast<int64_t>(readVarint(p, end));
    else if (field == 8 && wt == 0) lat = zigzag64(readVarint(p, end));
    else if (field == 9 && wt == 0) lon = zigzag64(readVarint(p, end));
    else skipField(wt, p, end);
  }
  auto it = std::lower_bound(sortedNodeIds.begin(), sortedNodeIds.end(), id);
  if (it != sortedNodeIds.end() && *it == id) {
    size_t idx = static_cast<size_t>(it - sortedNodeIds.begin());
    double dLat = 1e-9 * static_cast<double>(latOffset + static_cast<int64_t>(granularity) * lat);
    double dLon = 1e-9 * static_cast<double>(lonOffset + static_cast<int64_t>(granularity) * lon);
    nodeCoords[idx] = packLatLon(
      static_cast<int32_t>(std::llround(dLat * 1e7)),
      static_cast<int32_t>(std::llround(dLon * 1e7))
    );
  }
}

double haversineMeters(double lat1, double lon1, double lat2, double lon2) {
  constexpr double R = 6371008.8;
  constexpr double toRad = 3.14159265358979323846 / 180.0;
  double dLat = (lat2 - lat1) * toRad;
  double dLon = (lon2 - lon1) * toRad;
  double sLat = std::sin(dLat * 0.5);
  double sLon = std::sin(dLon * 0.5);
  double a = sLat * sLat + std::cos(lat1 * toRad) * std::cos(lat2 * toRad) * sLon * sLon;
  return 2.0 * R * std::atan2(std::sqrt(a), std::sqrt(std::max(0.0, 1.0 - a)));
}

uint8_t lookupCountryIdx(double lat, double lng, const std::vector<uint8_t>& grid, bool strictGridOnly) {
  if (grid.size() == static_cast<size_t>(GRID_ROWS * GRID_COLS)) {
    int r = static_cast<int>(std::floor((lat - GRID_MIN_LAT) / GRID_STEP));
    int c = static_cast<int>(std::floor((lng - GRID_MIN_LNG) / GRID_STEP));
    if (r >= 0 && r < GRID_ROWS && c >= 0 && c < GRID_COLS) {
      uint8_t v = grid[static_cast<size_t>(r * GRID_COLS + c)];
      if (v < 4) return v;
      if (v == 254 || strictGridOnly) return 254;
    } else if (strictGridOnly) {
      return 254;
    }
  }
  if (strictGridOnly) return 254;
  if (lng < -5.35 && lat >= 53.9 && lat <= 55.4) return 3; // Northern Ireland
  if (lat >= 55.82 || (lat >= 54.98 && lng < -2.65)) return 1; // Scotland
  if (lat >= 51.35 && lat <= 53.45 && lng <= -2.95) return 2; // Wales
  return 0; // England
}

// Check what kind of primitives a blob contains (returns bitmask: 1=nodes, 2=ways)
int inspectBlobType(std::ifstream& f, const BlobIndexEntry& b, std::vector<uint8_t>& comp, std::vector<uint8_t>& raw) {
  if (b.type != "OSMData") return 0;
  comp.resize(b.dataSize);
  f.seekg(static_cast<std::streamoff>(b.dataOffset));
  f.read(reinterpret_cast<char*>(comp.data()), b.dataSize);
  if (!decompressBlob(comp.data(), b.dataSize, raw)) return 0;

  const uint8_t* p = raw.data();
  const uint8_t* end = p + raw.size();
  int mask = 0;
  while (p < end) {
    uint64_t tag = readVarint(p, end);
    uint32_t field = static_cast<uint32_t>(tag >> 3);
    uint32_t wt = static_cast<uint32_t>(tag & 7);
    if (field == 2 && wt == 2) {
      uint64_t l = readVarint(p, end);
      const uint8_t* gp = p;
      const uint8_t* gend = std::min(end, p + static_cast<size_t>(l));
      while (gp < gend) {
        uint64_t gtag = readVarint(gp, gend);
        uint32_t gf = static_cast<uint32_t>(gtag >> 3);
        uint32_t gwt = static_cast<uint32_t>(gtag & 7);
        if ((gf == 1 || gf == 2) && gwt == 2) mask |= 1;
        else if (gf == 3 && gwt == 2) mask |= 2;
        skipField(gwt, gp, gend);
      }
      p = gend;
    } else {
      skipField(wt, p, end);
    }
  }
  return mask;
}

// ============================================================================
// STAGE 1: Single-region PBF extractor
// ============================================================================
int runExtractRegion(const std::string& inputPath, const std::string& gridPath,
                     bool niOnly, const std::string& outBinGzPath) {
  std::vector<uint8_t> countryGrid;
  {
    std::ifstream gfs(gridPath, std::ios::binary | std::ios::ate);
    if (gfs) {
      size_t gsize = static_cast<size_t>(gfs.tellg());
      gfs.seekg(0);
      countryGrid.resize(gsize);
      gfs.read(reinterpret_cast<char*>(countryGrid.data()), gsize);
    }
  }

  std::ifstream ifs(inputPath, std::ios::binary | std::ios::ate);
  if (!ifs) {
    std::cerr << "Failed to open PBF: " << inputPath << "\n";
    return 1;
  }
  const uint64_t fileSize = static_cast<uint64_t>(ifs.tellg());
  ifs.seekg(0);

  std::vector<BlobIndexEntry> blobs;
  blobs.reserve(8192);
  int64_t osmReplTs = 0;

  std::vector<uint8_t> scratch;
  while (static_cast<uint64_t>(ifs.tellg()) + 4 <= fileSize) {
    uint8_t lenBytes[4];
    ifs.read(reinterpret_cast<char*>(lenBytes), 4);
    uint32_t headerSize = (static_cast<uint32_t>(lenBytes[0]) << 24) |
                          (static_cast<uint32_t>(lenBytes[1]) << 16) |
                          (static_cast<uint32_t>(lenBytes[2]) << 8) |
                          static_cast<uint32_t>(lenBytes[3]);
    if (headerSize == 0 || headerSize > 65536) return 1;
    scratch.resize(headerSize);
    ifs.read(reinterpret_cast<char*>(scratch.data()), headerSize);
    std::string btype;
    uint32_t dsize = 0;
    if (!parseBlobHeader(scratch.data(), headerSize, btype, dsize)) return 1;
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
          if (f == 32 && wt == 0) osmReplTs = static_cast<int64_t>(readVarint(p, end));
          else skipField(wt, p, end);
        }
      }
    } else {
      blobs.push_back(BlobIndexEntry{dataOff, dsize, btype});
      ifs.seekg(static_cast<std::streamoff>(dsize), std::ios::cur);
    }
  }

  // Binary search for first Way blob (Geofabrik PBFs are ordered: Nodes -> Ways -> Relations)
  size_t firstWayBlob = 0;
  size_t lastNodeBlob = blobs.size();
  {
    std::vector<uint8_t> comp, raw;
    size_t lo = 0, hi = blobs.size();
    while (lo < hi) {
      size_t mid = lo + ((hi - lo) >> 1);
      int m = inspectBlobType(ifs, blobs[mid], comp, raw);
      if (m & 1) lo = mid + 1;
      else hi = mid;
    }
    firstWayBlob = (lo > 0) ? (lo - 1) : 0;
    lastNodeBlob = std::min(blobs.size(), lo + 1);
  }
  ifs.close();

  unsigned numThreads = std::min<unsigned>(4, std::max<unsigned>(2, std::thread::hardware_concurrency()));

  // Pass 1: Extract road ways from blobs [firstWayBlob .. blobs.size())
  std::atomic<size_t> nextBlob{firstWayBlob};
  std::vector<std::vector<ExtractedWayRecord>> threadWays(numThreads);
  std::vector<std::vector<int64_t>> threadNodeIds(numThreads);

  auto pass1Worker = [&](unsigned tid) {
    std::ifstream f(inputPath, std::ios::binary);
    std::vector<uint8_t> comp, raw;
    std::vector<std::string> st;
    size_t nextDedupe = 4000000;
    while (true) {
      size_t idx = nextBlob.fetch_add(1);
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

      int32_t highwayIdx = -1;
      for (size_t i = 0; i < st.size(); ++i) {
        if (st[i] == "highway") {
          highwayIdx = static_cast<int32_t>(i);
          break;
        }
      }
      if (highwayIdx < 0) continue;

      for (const auto& g : groups) {
        const uint8_t* gp = g.first;
        const uint8_t* gend = gp + g.second;
        while (gp < gend) {
          uint64_t tag = readVarint(gp, gend);
          uint32_t field = static_cast<uint32_t>(tag >> 3);
          uint32_t wt = static_cast<uint32_t>(tag & 7);
          if (field == 3 && wt == 2) {
            uint64_t l = readVarint(gp, gend);
            size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(gend - gp)));
            parseWayIntoVector(gp, sl, st, highwayIdx, threadWays[tid], threadNodeIds[tid], nextDedupe);
            gp += sl;
          } else {
            skipField(wt, gp, gend);
          }
        }
      }
    }
    std::sort(threadNodeIds[tid].begin(), threadNodeIds[tid].end());
    threadNodeIds[tid].erase(std::unique(threadNodeIds[tid].begin(), threadNodeIds[tid].end()), threadNodeIds[tid].end());
  };

  {
    std::vector<std::thread> pool;
    for (unsigned t = 0; t < numThreads; ++t) pool.emplace_back(pass1Worker, t);
    for (auto& th : pool) th.join();
  }

  size_t totalNodeIdsEst = 0;
  for (unsigned t = 0; t < numThreads; ++t) totalNodeIdsEst += threadNodeIds[t].size();
  std::vector<int64_t> sortedNodeIds;
  sortedNodeIds.reserve(totalNodeIdsEst);
  for (unsigned t = 0; t < numThreads; ++t) {
    sortedNodeIds.insert(sortedNodeIds.end(), threadNodeIds[t].begin(), threadNodeIds[t].end());
    threadNodeIds[t].clear();
    threadNodeIds[t].shrink_to_fit();
  }
  std::sort(sortedNodeIds.begin(), sortedNodeIds.end());
  sortedNodeIds.erase(std::unique(sortedNodeIds.begin(), sortedNodeIds.end()), sortedNodeIds.end());
  sortedNodeIds.shrink_to_fit();

  // Pass 2: Resolve needed node coordinates across blobs [0 .. lastNodeBlob)
  std::vector<uint64_t> nodeCoords(sortedNodeIds.size(), 0ULL);
  nextBlob.store(0);
  auto pass2Worker = [&](unsigned /*tid*/) {
    std::ifstream f(inputPath, std::ios::binary);
    std::vector<uint8_t> comp, raw;
    while (true) {
      size_t idx = nextBlob.fetch_add(1);
      if (idx >= lastNodeBlob) break;
      const auto& b = blobs[idx];
      if (b.type != "OSMData") continue;
      comp.resize(b.dataSize);
      f.seekg(static_cast<std::streamoff>(b.dataOffset));
      f.read(reinterpret_cast<char*>(comp.data()), b.dataSize);
      if (!decompressBlob(comp.data(), b.dataSize, raw)) continue;

      const uint8_t* p = raw.data();
      const uint8_t* end = p + raw.size();
      int32_t granularity = 100;
      int64_t latOffset = 0, lonOffset = 0;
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
            parseSingleNodeCoord(gp, sl, granularity, latOffset, lonOffset, sortedNodeIds, nodeCoords);
            gp += sl;
          } else if (field == 2 && wt == 2) {
            uint64_t l = readVarint(gp, gend);
            size_t sl = static_cast<size_t>(std::min<uint64_t>(l, static_cast<uint64_t>(gend - gp)));
            parseDenseNodesCoords(gp, sl, granularity, latOffset, lonOffset, sortedNodeIds, nodeCoords);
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

  // Pass 3: Write resolved ways to compact gzipped binary file
  void* gz = g_gzopen(outBinGzPath.c_str(), "wb3");
  if (!gz) {
    std::cerr << "Failed to create " << outBinGzPath << "\n";
    return 1;
  }
  const char magic[4] = {'U', 'K', 'R', '2'};
  gzWriteExact(gz, magic, 4);
  gzWriteExact(gz, &osmReplTs, sizeof(osmReplTs));

  size_t kept = 0;
  size_t filteredOut = 0;
  double totalKm = 0.0;

  std::vector<std::pair<double, double>> rawPts;
  ResolvedWayRecord rw;

  for (unsigned t = 0; t < numThreads; ++t) {
    for (const auto& w : threadWays[t]) {
      rawPts.clear();
      rawPts.reserve(w.refs.size());
      bool ok = true;
      for (int64_t r : w.refs) {
        auto it = std::lower_bound(sortedNodeIds.begin(), sortedNodeIds.end(), r);
        if (it == sortedNodeIds.end() || *it != r) { ok = false; break; }
        uint64_t packed = nodeCoords[static_cast<size_t>(it - sortedNodeIds.begin())];
        if (packed == 0ULL) { ok = false; break; }
        int32_t latE7 = 0, lonE7 = 0;
        unpackLatLon(packed, latE7, lonE7);
        rawPts.emplace_back(static_cast<double>(latE7) / 1e7, static_cast<double>(lonE7) / 1e7);
      }
      if (!ok || rawPts.size() < 2) continue;

      const auto& mid = rawPts[rawPts.size() / 2];
      uint8_t cIdx = lookupCountryIdx(mid.first, mid.second, countryGrid, niOnly);
      if (niOnly) {
        if (cIdx != 3) {
          filteredOut++;
          continue;
        }
      } else if (cIdx >= 4) {
        filteredOut++;
        continue;
      }

      double lengthM = 0.0;
      for (size_t i = 1; i < rawPts.size(); ++i) {
        lengthM += haversineMeters(rawPts[i - 1].first, rawPts[i - 1].second, rawPts[i].first, rawPts[i].second);
      }

      rw.id = w.id;
      rw.cls = w.cls;
      rw.hwCode = w.hwCode;
      rw.countryIdx = cIdx;
      rw.lengthM = static_cast<uint32_t>(std::llround(lengthM));
      rw.origNodeCount = static_cast<uint16_t>(std::min<size_t>(rawPts.size(), 65535));
      rw.ref = w.ref;
      rw.name = w.name;
      rw.maxspeed = w.maxspeed;
      rw.lanes = w.lanes;
      rw.oneway = w.oneway;
      rw.surface = w.surface;
      rw.bridge = w.bridge;
      rw.tunnel = w.tunnel;
      rw.operatorTag = w.operatorTag;
      rw.coordsE5.clear();
      rw.coordsE5.reserve(rawPts.size());
      for (const auto& pt : rawPts) {
        int32_t la5 = static_cast<int32_t>(std::llround(pt.first * 1e5));
        int32_t ln5 = static_cast<int32_t>(std::llround(pt.second * 1e5));
        // Skip exact duplicate consecutive quantized points (keeps start & end intact)
        if (!rw.coordsE5.empty() && rw.coordsE5.back().first == la5 && rw.coordsE5.back().second == ln5 && rawPts.size() > 2) {
          continue;
        }
        rw.coordsE5.emplace_back(la5, ln5);
      }
      if (rw.coordsE5.size() < 2) {
        rw.coordsE5.clear();
        rw.coordsE5.emplace_back(
          static_cast<int32_t>(std::llround(rawPts.front().first * 1e5)),
          static_cast<int32_t>(std::llround(rawPts.front().second * 1e5))
        );
        rw.coordsE5.emplace_back(
          static_cast<int32_t>(std::llround(rawPts.back().first * 1e5)),
          static_cast<int32_t>(std::llround(rawPts.back().second * 1e5))
        );
      }

      writeResolvedWayGz(gz, rw);
      kept++;
      totalKm += lengthM / 1000.0;
    }
    threadWays[t].clear();
    threadWays[t].shrink_to_fit();
  }
  g_gzclose(gz);

  std::cout << "  -> extracted " << kept << " ways (" << std::fixed << std::setprecision(1) << totalKm
            << " km), filtered_outside=" << filteredOut << "\n";
  return 0;
}

// ============================================================================
// STAGE 2: Merge all regional .bin.gz files -> deduplicated v2 tiles + manifest
// ============================================================================

inline uint64_t splitmix64(uint64_t x) {
  x += 0x9e3779b97f4a7c15ULL;
  x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
  x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
  return x ^ (x >> 31);
}

// Open-addressing dynamic hash set for deduplicating OSM Way IDs (0 = empty slot)
struct FlatWayIdSet {
  std::vector<int64_t> table;
  size_t count = 0;

  FlatWayIdSet() : table(1u << 22, 0) {} // 32 MB initial

  void grow() {
    std::vector<int64_t> next(table.size() * 2, 0);
    size_t mask = next.size() - 1;
    for (int64_t v : table) {
      if (v == 0) continue;
      size_t idx = static_cast<size_t>(splitmix64(static_cast<uint64_t>(v))) & mask;
      while (next[idx] != 0) idx = (idx + 1) & mask;
      next[idx] = v;
    }
    table.swap(next);
  }

  // Returns true if inserted (new), false if duplicate
  bool insert(int64_t id) {
    if (id == 0) id = 1;
    if ((count + 1) * 10 >= table.size() * 7) grow();
    size_t mask = table.size() - 1;
    size_t idx = static_cast<size_t>(splitmix64(static_cast<uint64_t>(id))) & mask;
    while (true) {
      int64_t cur = table[idx];
      if (cur == 0) {
        table[idx] = id;
        count++;
        return true;
      }
      if (cur == id) return false;
      idx = (idx + 1) & mask;
    }
  }
};

// Open-addressing dynamic node coordinate counter (counts unique nodes & junction nodes deg >= 2)
// Stores 62-bit packed key in low bits + 2-bit degree (1 or 2) in top bits; 0 = empty slot
struct FlatNodeDegreeSet {
  std::vector<uint64_t> table;
  size_t uniqueCount = 0;
  size_t junctionCount = 0;

  static constexpr uint64_t KEY_MASK = (1ULL << 62) - 1ULL;
  static constexpr uint64_t DEG1_BIT = (1ULL << 62);
  static constexpr uint64_t DEG2_BIT = (2ULL << 62);

  FlatNodeDegreeSet() : table(1u << 22, 0ULL) {} // 32 MB initial, grows up to 256 MB

  void grow() {
    std::vector<uint64_t> next(table.size() * 2, 0ULL);
    size_t mask = next.size() - 1;
    for (uint64_t slot : table) {
      if (slot == 0ULL) continue;
      uint64_t key = slot & KEY_MASK;
      size_t idx = static_cast<size_t>(splitmix64(key)) & mask;
      while (next[idx] != 0ULL) idx = (idx + 1) & mask;
      next[idx] = slot;
    }
    table.swap(next);
  }

  void addCoord(int32_t latE5, int32_t lngE5) {
    if ((uniqueCount + 1) * 10 >= table.size() * 7) grow();
    uint64_t la = static_cast<uint64_t>(static_cast<uint32_t>(latE5 + 10000000)) & 0x7FFFFFFFULL;
    uint64_t ln = static_cast<uint64_t>(static_cast<uint32_t>(lngE5 + 20000000)) & 0x7FFFFFFFULL;
    uint64_t key = ((la << 31) | ln) & KEY_MASK;
    if (key == 0ULL) key = 1ULL;
    size_t mask = table.size() - 1;
    size_t idx = static_cast<size_t>(splitmix64(key)) & mask;
    while (true) {
      uint64_t slot = table[idx];
      if (slot == 0ULL) {
        table[idx] = key | DEG1_BIT;
        uniqueCount++;
        return;
      }
      if ((slot & KEY_MASK) == key) {
        if ((slot & DEG2_BIT) == 0ULL) {
          table[idx] = key | DEG2_BIT;
          junctionCount++;
        }
        return;
      }
      idx = (idx + 1) & mask;
    }
  }
};

double sqSegDistE5(int32_t px, int32_t py, int32_t ax, int32_t ay, int32_t bx, int32_t by) {
  double x = ax, y = ay;
  double dx = bx - x, dy = by - y;
  if (dx != 0.0 || dy != 0.0) {
    double t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);
    if (t > 1.0) { x = bx; y = by; }
    else if (t > 0.0) { x += dx * t; y += dy * t; }
  }
  dx = px - x;
  dy = py - y;
  return dx * dx + dy * dy;
}

std::vector<std::pair<int32_t, int32_t>> simplifyDPE5(
    const std::vector<std::pair<int32_t, int32_t>>& pts, double tolE5) {
  if (pts.size() <= 2) return pts;
  const double sqTol = tolE5 * tolE5;
  std::vector<uint8_t> keep(pts.size(), 0);
  keep.front() = 1;
  keep.back() = 1;
  std::vector<std::pair<size_t, size_t>> stack;
  stack.emplace_back(0, pts.size() - 1);
  while (!stack.empty()) {
    auto [first, last] = stack.back();
    stack.pop_back();
    double maxSq = 0.0;
    size_t index = 0;
    for (size_t i = first + 1; i < last; ++i) {
      double d = sqSegDistE5(pts[i].second, pts[i].first,
                             pts[first].second, pts[first].first,
                             pts[last].second, pts[last].first);
      if (d > maxSq) { index = i; maxSq = d; }
    }
    if (maxSq > sqTol && index > first) {
      keep[index] = 1;
      stack.emplace_back(first, index);
      stack.emplace_back(index, last);
    }
  }
  std::vector<std::pair<int32_t, int32_t>> out;
  out.reserve(pts.size());
  for (size_t i = 0; i < pts.size(); ++i) {
    if (keep[i]) out.push_back(pts[i]);
  }
  return out;
}

// Formats a single compact v2 tuple:
// [id, hwCode, countryIdx, lengthM, nodeCount, [lat0E5, lng0E5, dLat1, dLng1, ...], {r,n,s,l,o,u,b,t,p}?]
void formatCompactTuple(std::string& out, const ResolvedWayRecord& w,
                        const std::vector<std::pair<int32_t, int32_t>>& pts) {
  out.clear();
  char buf[128];
  int n = std::snprintf(buf, sizeof(buf), "[%lld,%u,%u,%u,%u,[",
                        static_cast<long long>(w.id),
                        static_cast<unsigned>(w.hwCode),
                        static_cast<unsigned>(w.countryIdx),
                        static_cast<unsigned>(w.lengthM),
                        static_cast<unsigned>(w.origNodeCount));
  out.append(buf, static_cast<size_t>(n));

  int32_t prevLat = 0, prevLng = 0;
  for (size_t i = 0; i < pts.size(); ++i) {
    int32_t dLat = (i == 0) ? pts[i].first : (pts[i].first - prevLat);
    int32_t dLng = (i == 0) ? pts[i].second : (pts[i].second - prevLng);
    prevLat = pts[i].first;
    prevLng = pts[i].second;
    int cn = std::snprintf(buf, sizeof(buf), (i == 0) ? "%d,%d" : ",%d,%d", dLat, dLng);
    out.append(buf, static_cast<size_t>(cn));
  }
  out.push_back(']');

  bool hasTag = !w.ref.empty() || !w.name.empty() || !w.maxspeed.empty() ||
                !w.lanes.empty() || !w.oneway.empty() || !w.surface.empty() ||
                !w.bridge.empty() || !w.tunnel.empty() || !w.operatorTag.empty();
  if (hasTag) {
    out += ",{";
    bool first = true;
    auto addTag = [&](char key, const std::string& val) {
      if (val.empty()) return;
      if (!first) out.push_back(',');
      first = false;
      out.push_back('"');
      out.push_back(key);
      out += "\":";
      appendJsonEscaped(out, val);
    };
    addTag('r', w.ref);
    addTag('n', w.name);
    addTag('s', w.maxspeed);
    addTag('l', w.lanes);
    addTag('o', w.oneway);
    addTag('u', w.surface);
    addTag('b', w.bridge);
    addTag('t', w.tunnel);
    addTag('p', w.operatorTag);
    out.push_back('}');
  }
  out.push_back(']');
}

std::string buildV2EnvelopeHeader(uint8_t cls) {
  std::string h = "{\"v\":2,\"cls\":\"";
  h += CLASS_NAMES[cls & 3];
  h += "\",\"hw\":[";
  for (int i = 0; i < 13; ++i) {
    if (i > 0) h.push_back(',');
    h.push_back('"');
    h += HW_NAMES[i];
    h.push_back('"');
  }
  h += "],\"c\":[\"England\",\"Scotland\",\"Wales\",\"Northern Ireland\"],\"r\":[";
  return h;
}

void writeTilePartEntry(std::ostream& os, uint8_t cls, int32_t latIdx, int32_t lngIdx, const std::string& json) {
  os.write(reinterpret_cast<const char*>(&cls), sizeof(cls));
  os.write(reinterpret_cast<const char*>(&latIdx), sizeof(latIdx));
  os.write(reinterpret_cast<const char*>(&lngIdx), sizeof(lngIdx));
  uint32_t len = static_cast<uint32_t>(json.size());
  os.write(reinterpret_cast<const char*>(&len), sizeof(len));
  os.write(json.data(), len);
}

bool readTilePartEntry(std::istream& is, uint8_t& cls, int32_t& latIdx, int32_t& lngIdx, std::string& json) {
  if (!is.read(reinterpret_cast<char*>(&cls), sizeof(cls))) return false;
  if (!is.read(reinterpret_cast<char*>(&latIdx), sizeof(latIdx))) return false;
  if (!is.read(reinterpret_cast<char*>(&lngIdx), sizeof(lngIdx))) return false;
  uint32_t len = 0;
  if (!is.read(reinterpret_cast<char*>(&len), sizeof(len))) return false;
  json.resize(len);
  if (len > 0) is.read(&json[0], len);
  return true;
}

int runMergeRegions(const std::string& regionsDir, const std::string& cacheDir, const std::string& outPublicDir) {
  std::vector<std::string> regionFiles;
  {
    DIR* dp = opendir(regionsDir.c_str());
    if (!dp) {
      std::cerr << "Failed to open regions dir: " << regionsDir << "\n";
      return 1;
    }
    struct dirent* ent = nullptr;
    while ((ent = readdir(dp)) != nullptr) {
      std::string name = ent->d_name;
      if (name.size() > 7 && name.substr(name.size() - 7) == ".bin.gz") {
        regionFiles.push_back(regionsDir + "/" + name);
      }
    }
    closedir(dp);
  }
  std::sort(regionFiles.begin(), regionFiles.end());
  if (regionFiles.empty()) {
    std::cerr << "No .bin.gz region files found in " << regionsDir << "\n";
    return 1;
  }
  std::cerr << "Merging " << regionFiles.size() << " Geofabrik regional road extracts...\n";

  constexpr unsigned NUM_PARTS = 32;
  std::vector<std::string> partPaths(NUM_PARTS);
  std::vector<std::ofstream> partStreams(NUM_PARTS);
  for (unsigned p = 0; p < NUM_PARTS; ++p) {
    partPaths[p] = cacheDir + "/tmp_tile_part_" + std::to_string(p) + ".bin";
    partStreams[p].open(partPaths[p], std::ios::binary);
  }

  FlatWayIdSet seenWays;
  FlatNodeDegreeSet nodeDegrees;

  // Stream overview files directly to gz files to avoid holding overview strings in RAM!
  void* ovGz[4] = {nullptr, nullptr, nullptr, nullptr};
  size_t overviewCounts[4] = {0, 0, 0, 0};
  for (int c = 0; c < 4; ++c) {
    std::string ovPath = outPublicDir + "/overview-" + CLASS_NAMES[c] + ".json.gz";
    ovGz[c] = g_gzopen(ovPath.c_str(), "wb6");
    std::string hdr = buildV2EnvelopeHeader(static_cast<uint8_t>(c));
    gzWriteExact(ovGz[c], hdr.data(), hdr.size());
  }

  size_t classSegments[4] = {0, 0, 0, 0};
  size_t classVertices[4] = {0, 0, 0, 0};
  double classLengthMeters[4] = {0.0, 0.0, 0.0, 0.0};
  size_t classNamed[4] = {0, 0, 0, 0};
  size_t classRefTagged[4] = {0, 0, 0, 0};
  size_t classMaxspeedTagged[4] = {0, 0, 0, 0};
  size_t classBridges[4] = {0, 0, 0, 0};
  size_t classTunnels[4] = {0, 0, 0, 0};

  size_t countrySegments[4] = {0, 0, 0, 0};
  size_t countryVertices[4] = {0, 0, 0, 0};
  double countryLengthMeters[4] = {0.0, 0.0, 0.0, 0.0};
  size_t countryClassSegments[4][4] = {{0}};
  double countryClassLengthMeters[4][4] = {{0.0}};
  size_t hwTagCounts[13] = {0};

  size_t totalSegments = 0;
  size_t totalVertices = 0;
  double totalLengthMeters = 0.0;
  size_t duplicatesSkipped = 0;
  int64_t latestOsmReplTs = 0;

  ResolvedWayRecord w;
  std::string tupleBuf;
  tupleBuf.reserve(2048);

  for (const std::string& rf : regionFiles) {
    void* gz = g_gzopen(rf.c_str(), "rb");
    if (!gz) {
      std::cerr << "Warning: failed to open " << rf << "\n";
      continue;
    }
    char magic[4];
    int64_t replTs = 0;
    if (!gzReadExact(gz, magic, 4) || std::memcmp(magic, "UKR2", 4) != 0 ||
        !gzReadExact(gz, &replTs, sizeof(replTs))) {
      g_gzclose(gz);
      continue;
    }
    if (replTs > latestOsmReplTs) latestOsmReplTs = replTs;

    while (readResolvedWayGz(gz, w)) {
      if (!seenWays.insert(w.id)) {
        duplicatesSkipped++;
        continue;
      }
      if (w.coordsE5.size() < 2) continue;

      uint8_t cls = w.cls & 3;
      uint8_t cIdx = w.countryIdx & 3;
      uint8_t hw = (w.hwCode < 13) ? w.hwCode : 11;

      int32_t minLatE5 = INT32_MAX, maxLatE5 = INT32_MIN;
      int32_t minLngE5 = INT32_MAX, maxLngE5 = INT32_MIN;
      for (const auto& pt : w.coordsE5) {
        if (pt.first < minLatE5) minLatE5 = pt.first;
        if (pt.first > maxLatE5) maxLatE5 = pt.first;
        if (pt.second < minLngE5) minLngE5 = pt.second;
        if (pt.second > maxLngE5) maxLngE5 = pt.second;
        nodeDegrees.addCoord(pt.first, pt.second);
      }

      double lenM = static_cast<double>(w.lengthM);
      totalSegments++;
      totalVertices += w.origNodeCount;
      totalLengthMeters += lenM;

      classSegments[cls]++;
      classVertices[cls] += w.origNodeCount;
      classLengthMeters[cls] += lenM;
      if (!w.name.empty()) classNamed[cls]++;
      if (!w.ref.empty()) classRefTagged[cls]++;
      if (!w.maxspeed.empty()) classMaxspeedTagged[cls]++;
      if (!w.bridge.empty()) classBridges[cls]++;
      if (!w.tunnel.empty()) classTunnels[cls]++;

      countrySegments[cIdx]++;
      countryVertices[cIdx] += w.origNodeCount;
      countryLengthMeters[cIdx] += lenM;
      countryClassSegments[cIdx][cls]++;
      countryClassLengthMeters[cIdx][cls] += lenM;
      hwTagCounts[hw]++;

      // National overview qualification (renders immediately at all zoom levels)
      bool includeInOverview = false;
      double dpTolE5 = 35.0; // 0.00035 deg
      if (cls == 0) {
        includeInOverview = true; // 100% of UK motorways & slip roads
        dpTolE5 = 25.0;
      } else if (cls == 1) {
        includeInOverview = (w.lengthM >= 35 || (hw != 3 && hw != 5));
        dpTolE5 = 45.0;
      } else if (cls == 2) {
        includeInOverview = (w.lengthM >= 35 || hw != 7);
        dpTolE5 = 45.0;
      } else {
        if (hw == 8 && w.lengthM >= 180) {
          includeInOverview = true;
          dpTolE5 = 65.0;
        } else if ((hw == 10 || hw == 11) && w.lengthM >= 550) {
          includeInOverview = true;
          dpTolE5 = 75.0;
        }
      }

      if (includeInOverview) {
        auto simp = simplifyDPE5(w.coordsE5, dpTolE5);
        formatCompactTuple(tupleBuf, w, simp);
        if (overviewCounts[cls] > 0) gzWriteExact(ovGz[cls], ",", 1);
        gzWriteExact(ovGz[cls], tupleBuf.data(), tupleBuf.size());
        overviewCounts[cls]++;
      }

      // Full-resolution 1e-5 deg (1.1m) compact tuple for spatial vector tiles
      formatCompactTuple(tupleBuf, w, w.coordsE5);

      int scale = (cls == 3) ? 4 : 1;
      int32_t latMinIdx = static_cast<int32_t>(std::floor((static_cast<double>(minLatE5) / 1e5) * scale));
      int32_t latMaxIdx = static_cast<int32_t>(std::floor((static_cast<double>(maxLatE5) / 1e5) * scale));
      int32_t lngMinIdx = static_cast<int32_t>(std::floor((static_cast<double>(minLngE5) / 1e5) * scale));
      int32_t lngMaxIdx = static_cast<int32_t>(std::floor((static_cast<double>(maxLngE5) / 1e5) * scale));

      // Guard against rare malformed multi-degree geometries
      if (latMaxIdx - latMinIdx > 6) latMaxIdx = latMinIdx + 6;
      if (lngMaxIdx - lngMinIdx > 6) lngMaxIdx = lngMinIdx + 6;

      for (int32_t la = latMinIdx; la <= latMaxIdx; ++la) {
        for (int32_t ln = lngMinIdx; ln <= lngMaxIdx; ++ln) {
          uint32_t h = static_cast<uint32_t>((la * 73856093) ^ (ln * 19349663) ^ (cls * 83492791));
          unsigned partIdx = h % NUM_PARTS;
          writeTilePartEntry(partStreams[partIdx], cls, la, ln, tupleBuf);
        }
      }
    }
    g_gzclose(gz);
  }

  for (int c = 0; c < 4; ++c) {
    gzWriteExact(ovGz[c], "]}", 2);
    g_gzclose(ovGz[c]);
  }
  for (unsigned p = 0; p < NUM_PARTS; ++p) {
    partStreams[p].close();
  }

  size_t activeUniqueNodes = nodeDegrees.uniqueCount;
  size_t junctionNodes = nodeDegrees.junctionCount;

  // Release hash tables before writing spatial vector tiles
  seenWays.table.clear();
  seenWays.table.shrink_to_fit();
  nodeDegrees.table.clear();
  nodeDegrees.table.shrink_to_fit();

  std::cerr << "Merge pass 1 complete: " << totalSegments << " unique UK road ways ("
            << duplicatesSkipped << " cross-border duplicates removed), "
            << std::fixed << std::setprecision(1) << (totalLengthMeters / 1000.0) << " km, "
            << activeUniqueNodes << " unique nodes, " << junctionNodes << " junctions\n";

  // Write spatial vector tiles in parallel across partitions
  unsigned numThreads = std::min<unsigned>(4, std::max<unsigned>(2, std::thread::hardware_concurrency()));
  std::atomic<unsigned> nextPart{0};
  std::mutex tileMetaMutex;
  std::set<std::string> tileKeysByClass[4];
  size_t totalTilesWritten = 0;

  auto tileWorker = [&]() {
    while (true) {
      unsigned p = nextPart.fetch_add(1);
      if (p >= NUM_PARTS) break;

      std::ifstream pin(partPaths[p], std::ios::binary);
      if (!pin) continue;

      std::map<std::tuple<uint8_t, int32_t, int32_t>, std::vector<std::string>> bucket;
      uint8_t cls = 0;
      int32_t latIdx = 0, lngIdx = 0;
      std::string jline;
      while (readTilePartEntry(pin, cls, latIdx, lngIdx, jline)) {
        bucket[{cls, latIdx, lngIdx}].push_back(std::move(jline));
      }
      pin.close();
      std::remove(partPaths[p].c_str());

      std::vector<std::pair<uint8_t, std::string>> localKeys;
      for (auto& kv : bucket) {
        auto [c, la, ln] = kv.first;
        auto& lines = kv.second;
        std::string key = std::to_string(la) + "_" + std::to_string(ln);
        std::string tilePath = outPublicDir + "/tiles/" + CLASS_NAMES[c & 3] + "/" + key + ".json.gz";
        std::string payload = buildV2EnvelopeHeader(c & 3);
        size_t est = payload.size() + 4;
        for (const auto& s : lines) est += s.size() + 1;
        payload.reserve(est);
        for (size_t i = 0; i < lines.size(); ++i) {
          if (i > 0) payload.push_back(',');
          payload += lines[i];
        }
        payload += "]}";
        writeGzipFile(tilePath, payload, "wb6");
        localKeys.emplace_back(c & 3, key);
      }

      std::lock_guard<std::mutex> lk(tileMetaMutex);
      for (const auto& pr : localKeys) {
        tileKeysByClass[pr.first].insert(pr.second);
        totalTilesWritten++;
      }
    }
  };

  {
    std::vector<std::thread> pool;
    for (unsigned t = 0; t < numThreads; ++t) pool.emplace_back(tileWorker);
    for (auto& th : pool) th.join();
  }

  std::cerr << "Spatial tiling complete: wrote " << totalTilesWritten << " gzipped vector tiles\n";

  // Format timestamps
  char replIso[64] = {0};
  if (latestOsmReplTs > 0) {
    std::time_t ts = static_cast<std::time_t>(latestOsmReplTs);
    std::tm gm{};
    gmtime_r(&ts, &gm);
    std::strftime(replIso, sizeof(replIso), "%Y-%m-%dT%H:%M:%SZ", &gm);
  } else {
    std::time_t now = std::time(nullptr);
    std::tm gm{};
    gmtime_r(&now, &gm);
    std::strftime(replIso, sizeof(replIso), "%Y-%m-%dT%H:%M:%SZ", &gm);
  }

  char nowIso[64] = {0};
  {
    std::time_t now = std::time(nullptr);
    std::tm gm{};
    gmtime_r(&now, &gm);
    std::strftime(nowIso, sizeof(nowIso), "%Y-%m-%dT%H:%M:%SZ", &gm);
  }

  static const char* CLASS_LABELS[4] = {
    "Motorways (including Slip Roads)",
    "A Roads (Primary & Non-Primary Routes)",
    "B Roads",
    "Minor Roads & Residential Streets"
  };
  static const char* CLASS_COLOURS[4] = {"#0284c7", "#15803d", "#d97706", "#64748b"};

  bool allFourNations = (countrySegments[0] > 0 && countrySegments[1] > 0 &&
                         countrySegments[2] > 0 && countrySegments[3] > 0);

  std::ostringstream man;
  man << std::fixed << std::setprecision(2);
  man << "{\n"
      << "  \"datasetId\": \"uk-geofabrik-osm-road-network-2026\",\n"
      << "  \"generatedAt\": " << jsonEscape(nowIso) << ",\n"
      << "  \"osmReplicationTimestamp\": " << latestOsmReplTs << ",\n"
      << "  \"osmReplicationIso\": " << jsonEscape(replIso) << ",\n"
      << "  \"source\": \"Geofabrik OpenStreetMap United Kingdom Regional & National Extracts (46 English Counties, Scotland, Wales & Northern Ireland)\",\n"
      << "  \"licence\": \"OpenStreetMap contributors (ODbL 1.0)\",\n"
      << "  \"coverage\": {\n"
      << "    \"nations\": [\"England\", \"Scotland\", \"Wales\", \"Northern Ireland\"],\n"
      << "    \"completeNationalCoverage\": " << (allFourNations ? "true" : "false") << ",\n"
      << "    \"syntheticGeometryCount\": 0\n"
      << "  },\n"
      << "  \"tileScales\": {\n"
      << "    \"motorways\": 1,\n"
      << "    \"a_roads\": 1,\n"
      << "    \"b_roads\": 1,\n"
      << "    \"minor_roads\": 4\n"
      << "  },\n"
      << "  \"totals\": {\n"
      << "    \"segments\": " << totalSegments << ",\n"
      << "    \"vertices\": " << totalVertices << ",\n"
      << "    \"uniqueNodes\": " << activeUniqueNodes << ",\n"
      << "    \"junctionNodes\": " << junctionNodes << ",\n"
      << "    \"totalLengthKm\": " << (totalLengthMeters / 1000.0) << ",\n"
      << "    \"spatialTiles\": " << totalTilesWritten << "\n"
      << "  },\n"
      << "  \"classes\": {\n";

  for (int c = 0; c < 4; ++c) {
    man << "    \"" << CLASS_NAMES[c] << "\": {\n"
        << "      \"id\": \"" << CLASS_NAMES[c] << "\",\n"
        << "      \"label\": " << jsonEscape(CLASS_LABELS[c]) << ",\n"
        << "      \"colour\": \"" << CLASS_COLOURS[c] << "\",\n"
        << "      \"segmentCount\": " << classSegments[c] << ",\n"
        << "      \"vertexCount\": " << classVertices[c] << ",\n"
        << "      \"totalLengthKm\": " << (classLengthMeters[c] / 1000.0) << ",\n"
        << "      \"overviewSegmentCount\": " << overviewCounts[c] << ",\n"
        << "      \"tileCount\": " << tileKeysByClass[c].size() << ",\n"
        << "      \"tileScale\": " << (c == 3 ? 4 : 1) << ",\n"
        << "      \"namedSegmentCount\": " << classNamed[c] << ",\n"
        << "      \"refNumberedCount\": " << classRefTagged[c] << ",\n"
        << "      \"maxspeedTaggedCount\": " << classMaxspeedTagged[c] << ",\n"
        << "      \"bridgeCount\": " << classBridges[c] << ",\n"
        << "      \"tunnelCount\": " << classTunnels[c] << "\n"
        << "    }" << (c < 3 ? "," : "") << "\n";
  }
  man << "  },\n"
      << "  \"byCountry\": {\n";

  for (int k = 0; k < 4; ++k) {
    man << "    \"" << COUNTRY_NAMES[k] << "\": {\n"
        << "      \"segmentCount\": " << countrySegments[k] << ",\n"
        << "      \"vertexCount\": " << countryVertices[k] << ",\n"
        << "      \"totalLengthKm\": " << (countryLengthMeters[k] / 1000.0) << ",\n"
        << "      \"byClass\": {\n";
    for (int c = 0; c < 4; ++c) {
      man << "        \"" << CLASS_NAMES[c] << "\": { \"segmentCount\": " << countryClassSegments[k][c]
          << ", \"totalLengthKm\": " << (countryClassLengthMeters[k][c] / 1000.0) << " }"
          << (c < 3 ? "," : "") << "\n";
    }
    man << "      }\n"
        << "    }" << (k < 3 ? "," : "") << "\n";
  }
  man << "  },\n"
      << "  \"highwayTagCounts\": {\n";
  {
    bool first = true;
    for (int i = 0; i < 13; ++i) {
      if (hwTagCounts[i] == 0) continue;
      if (!first) man << ",\n";
      first = false;
      man << "    \"" << HW_NAMES[i] << "\": " << hwTagCounts[i];
    }
    man << "\n";
  }
  man << "  },\n"
      << "  \"tileIndex\": {\n";
  for (int c = 0; c < 4; ++c) {
    man << "    \"" << CLASS_NAMES[c] << "\": [";
    size_t i = 0;
    for (const auto& tk : tileKeysByClass[c]) {
      if (i++ > 0) man << ',';
      man << '"' << tk << '"';
    }
    man << "]" << (c < 3 ? "," : "") << "\n";
  }
  man << "  }\n"
      << "}\n";

  std::string manifestJson = man.str();
  writeGzipFile(outPublicDir + "/manifest.json.gz", manifestJson, "wb6");
  {
    std::ofstream mfs(outPublicDir + "/manifest.json");
    mfs << manifestJson;
  }

  std::cerr << "Manifest written successfully to " << outPublicDir << "/manifest.json.gz\n";
  return 0;
}

} // namespace

int main(int argc, char** argv) {
  if (!loadZlib()) {
    std::cerr << "Failed to load libz.so.1 functions\n";
    return 1;
  }
  if (argc < 2) {
    std::cerr << "Usage:\n"
              << "  extract_osm_roads --extract <input.osm.pbf> <country_grid.bin> <ni_only:0|1> <out_region.bin.gz>\n"
              << "  extract_osm_roads --merge <regions_dir> <cache_dir> <out_public_dir>\n";
    return 1;
  }

  std::string mode = argv[1];
  if (mode == "--extract" && argc >= 6) {
    return runExtractRegion(argv[2], argv[3], std::string(argv[4]) == "1", argv[5]);
  }
  if (mode == "--merge" && argc >= 5) {
    return runMergeRegions(argv[2], argv[3], argv[4]);
  }

  std::cerr << "Invalid arguments\n";
  return 1;
}
