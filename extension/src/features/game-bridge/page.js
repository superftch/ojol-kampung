// KampungSebelah Diving Radar - Main World Injector (v1.8.0)
// Mengambil langsung objek Kerang 3D asli dari Three.js Scene Game & Auto-Pilot Langsung

import divingAvoid from "../diving/avoid.ts";
import divingHuman from "../diving/human.ts";
import divingHunt from "../diving/hunt.ts";
import divingOpen from "../diving/open.ts";
import divingRoute from "../diving/route.ts";
import divingShark from "../diving/shark.ts";

export function start() {
  console.log("[DivingRadar] Injector v1.8.0 initializing in page context...");
  const extensionVersion = __EXTENSION_VERSION__;

  // Log diagnostik Naik bareng (ring buffer, disalin dari HUD mancing lewat event ks_kru_log_dump)
  const KRU_LOG = window.__KS_KRU_LOG || (window.__KS_KRU_LOG = []);
  function kruLog(type, data = {}) {
    KRU_LOG.push({ t: new Date().toISOString(), type, ...data });
    if (KRU_LOG.length > 400) KRU_LOG.splice(0, KRU_LOG.length - 400);
  }
  window.__KS_KRU_LOG_PUSH = kruLog;
  // Realtime mancing game di-stop() saat document.hidden (tab lain, jendela di-minimize, atau di macOS jendela
  // tertutup penuh jendela lain). Catat perubahannya agar terlihat kapan kapten/penumpang "hilang" dari realtime.
  document.addEventListener("visibilitychange", () => {
    if (!/\/mancing/.test(location.pathname)) return;
    kruLog("visibility", { state: document.visibilityState, focus: document.hasFocus() });
  });
  window.addEventListener("ks_kru_log_dump", () => {
    window.dispatchEvent(new CustomEvent("ks_kru_log_dump_result", { detail: { entries: KRU_LOG.slice() } }));
  });
  // Nama kapten dari /api/pancing/kru (dikirim mancing.js) untuk memperbaiki entri kapten tanpa kode
  let kruKaptenNama = "";
  window.addEventListener("ks_kru_kapten", (e) => {
    const next = String(e.detail?.nama || "");
    if (next !== kruKaptenNama) kruLog("kapten-api", { nama: next || null });
    kruKaptenNama = next;
  });

  // 0. Passive fetch observer untuk /api/pancing (deteksi umpan aktif per lemparan & umpan dimakan / lepas / putus)
  if (!window.__KS_PANCING_FETCH_HOOKED && typeof window.fetch === "function") {
    window.__KS_PANCING_FETCH_HOOKED = true;
    const origFetch = window.fetch;
    const castUmpanById = Object.create(null);
    let lastCastUmpan = "";
    window.fetch = function (input, init) {
      const fetchPromise = origFetch.apply(this, arguments);
      try {
        const url = typeof input === "string" ? input : (input && input.url ? input.url : "");
        const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
        if (method === "POST" && /\/api\/pancing\/kru(?:\?|$)/.test(url)) {
          // Catat aksi kru yang dikirim halaman game sendiri (mis. auto "turun" saat kapten hilang >12 dtk)
          let kruBody = {};
          try { if (init && typeof init.body === "string") kruBody = JSON.parse(init.body); } catch (_) {}
          const mi = window.__KS_MANCING_INSTANCE;
          kruLog("game-post", {
            aksi: kruBody.aksi || null,
            id: kruBody.id || kruBody.teman || null,
            menumpang: !!mi?.numpang,
            kaptenTerlihat: mi ? !!mi.kaptenTerlihat : null,
            kaptenHilangDetik: mi && typeof mi.kaptenHilangDetik === "number" ? Math.round(mi.kaptenHilangDetik * 10) / 10 : null,
            hidden: document.hidden
          });
          fetchPromise.then((res) => {
            res.clone().json().then((d) => kruLog("game-post-res", { aksi: kruBody.aksi || null, status: res.status, pesan: d?.error?.message || d?.message || null })).catch(() => {});
          }).catch(() => {});
        }
        if (method === "POST" && /\/api\/kantor(?:\?|$)/.test(url)) {
          let kantorBody = {};
          try {
            if (init && typeof init.body === "string") kantorBody = JSON.parse(init.body);
          } catch (_) {}
          const action = String(kantorBody.action || "");
          fetchPromise.then((res) => {
            if (!res) return;
            res.clone().json().catch(() => null).then((data) => {
              window.dispatchEvent(new CustomEvent("ks_kantor_api_event", {
                detail: { action, status: res.status, ok: Boolean(res.ok), data }
              }));
            });
          }).catch(() => {});
        }
        if (method === "POST" && /\/api\/pancing(?:\?|$)/.test(url)) {
          let reqBody = {};
          try {
            if (init && typeof init.body === "string") {
              reqBody = JSON.parse(init.body);
            }
          } catch (_) {}

          fetchPromise.then((res) => {
            if (!res || !res.ok) return;
            res.clone().json().then((data) => {
              if (!data || typeof data !== "object") return;
              const aksi = String(reqBody.aksi || "").toLowerCase();
              const castId = data.lemparan?.id || reqBody.id || "";
              const rawUmpan = reqBody.umpan || data.lemparan?.umpan || "";
              if (rawUmpan) {
                lastCastUmpan = rawUmpan;
                if (castId) castUmpanById[castId] = rawUmpan;
              }
              const umpan = rawUmpan || (castId && castUmpanById[castId]) || lastCastUmpan || "";
              const statusUpper = String(data.lemparan?.status || "").toUpperCase();

              if (aksi === "lempar" && umpan) {
                const kail = Math.max(1, Math.min(3, Math.round(Number(reqBody.kail)) || 1));
                window.dispatchEvent(new CustomEvent("ks_mancing_cast_started", {
                  detail: { id: castId, umpan, kail }
                }));
              }

              if (data.dimakan) {
                window.dispatchEvent(new CustomEvent("ks_mancing_bait_lost", {
                  detail: {
                    id: castId,
                    reason: "dimakan",
                    source: aksi || "cek",
                    message: typeof data.dimakan === "string"
                      ? data.dimakan
                      : (data.dimakan?.pesan || data.dimakan?.nama || ""),
                    umpan
                  }
                }));
              } else if (aksi === "tarik" && data.hasil && data.hasil !== "dapat") {
                window.dispatchEvent(new CustomEvent("ks_mancing_bait_lost", {
                  detail: {
                    id: castId,
                    reason: String(data.hasil).toLowerCase(),
                    source: "tarik",
                    berhasil: typeof reqBody.berhasil === "boolean" ? reqBody.berhasil : undefined,
                    umpan
                  }
                }));
              } else if (aksi === "cek" && statusUpper === "KOSONG") {
                window.dispatchEvent(new CustomEvent("ks_mancing_bait_lost", {
                  detail: {
                    id: castId,
                    reason: "dimakan",
                    source: "cek",
                    umpan
                  }
                }));
              } else if (aksi === "cek" && ["DIMAKAN", "LEPAS", "PUTUS", "GAGAL", "HABIS"].includes(statusUpper)) {
                window.dispatchEvent(new CustomEvent("ks_mancing_bait_lost", {
                  detail: {
                    id: castId,
                    reason: statusUpper === "DIMAKAN" ? "dimakan" : "lepas_cek",
                    source: "cek",
                    umpan
                  }
                }));
              } else if (aksi === "batal") {
                window.dispatchEvent(new CustomEvent("ks_mancing_bait_lost", {
                  detail: {
                    id: castId,
                    reason: "batal",
                    source: "batal",
                    umpan
                  }
                }));
              }
            }).catch(() => {});
          }).catch(() => {});
        }
      } catch (_) {}
      return fetchPromise;
    };
  }

  function extractOtherMancingBoats(mInst) {
    const out = [];
    if (!mInst) return out;
    const sources = [mInst.teman, mInst.warga, mInst.lain, mInst.pemain];
    for (const src of sources) {
      if (!src) continue;
      const entries = src instanceof Map
        ? Array.from(src.entries())
        : Array.isArray(src)
        ? src.map((v, i) => [String(i), v])
        : (typeof src === "object" ? Object.entries(src) : []);
      for (const [key, item] of entries) {
        if (!item || typeof item !== "object") continue;
        // Penumpang Naik bareng (teman.ikut = {kode, kursi}) duduk di kapal kaptennya: bukan perahu terpisah.
        // Catatan: entri penumpang hanya punya `ikut` bila update realtime membawa look (a.a); tanpa itu ia
        // tampil sebagai perahu biasa, jadi mancing.js juga menyaring lewat nama kru & deteksi "ikut terbawa".
        if (item.ikut) continue;
        const bx = typeof item.x === "number" ? item.x : item.g?.position?.x;
        const bz = typeof item.z === "number" ? item.z : item.g?.position?.z;
        if (typeof bx === "number" && Number.isFinite(bx) && typeof bz === "number" && Number.isFinite(bz)) {
          out.push({ x: bx, z: bz, id: String(key), nama: typeof item.nama === "string" ? item.nama : "" });
        }
      }
      if (out.length > 0) break;
    }
    return out;
  }

  // Numpang: client game mengenali kapal kapten lewat teman.kode (dari look realtime a.a.kr, hanya diisi saat
  // entri dibuat). Bila entri kapten ada (kapalnya benar-benar terlihat) tapi kode kosong, client menganggap kapten
  // hilang & otomatis "turun" setelah 12 dtk. Isi kode HANYA bila tepat satu perahu non-penumpang bernama sama
  // dengan kapten dari /api/pancing/kru. Tidak memalsukan kehadiran: tanpa entri kapten, aturan 12 dtk tetap jalan.
  let lastNumpangKode = null;
  let lastKaptenSnapAt = 0;
  let lastKruStatusAt = 0;
  function normKruName(n) { return String(n || "").trim().toLowerCase(); }
  function repairNumpangCaptainCode(mInst, kaptenNama) {
    const kode = mInst?.numpang?.kode;
    if (!kode || !kaptenNama || !(mInst.teman instanceof Map)) return null;
    const cands = Array.from(mInst.teman.values()).filter(t => t && !t.ikut && normKruName(t.nama) === normKruName(kaptenNama));
    if (cands.length !== 1) return null;
    const cap = cands[0];
    if (cap.kode === kode) return null;
    if (cap.kode && cap.kode !== kode) return null; // kode lain = perahu orang lain bernama sama
    cap.kode = kode;
    return cap;
  }
  function watchNumpangCaptain(mInst) {
    if (!mInst) return;
    const kode = mInst.numpang?.kode || null;
    const nowStatus = Date.now();
    if (nowStatus - lastKruStatusAt > 15000) {
      lastKruStatusAt = nowStatus;
      const peers = mInst.teman instanceof Map ? Array.from(mInst.teman.values()) : [];
      kruLog("status", {
        hidden: document.hidden,
        focus: document.hasFocus(),
        menumpang: !!kode,
        perahuRealtime: peers.filter(t => t && !t.ikut).length,
        penumpangDiKapalku: peers.filter(t => t && t.ikut && t.ikut.kode === mInst.kodeSaya).map(t => t.nama),
        kodeSaya: mInst.kodeSaya || null
      });
    }
    if (kode !== lastNumpangKode) {
      kruLog(kode ? "numpang-mulai" : "numpang-selesai", { kode, kaptenNama: kruKaptenNama || null, hidden: document.hidden });
      lastNumpangKode = kode;
    }
    if (!kode) return;
    const fixed = repairNumpangCaptainCode(mInst, kruKaptenNama);
    if (fixed) kruLog("repair-kode-kapten", { nama: fixed.nama, kode });
    const hilang = typeof mInst.kaptenHilangDetik === "number" ? mInst.kaptenHilangDetik : 0;
    const now = Date.now();
    if (!mInst.kaptenTerlihat && hilang > 2 && now - lastKaptenSnapAt > 2000) {
      lastKaptenSnapAt = now;
      const me = typeof mInst.posisi === "function" ? mInst.posisi() : { x: 0, z: 0 };
      kruLog("kapten-tak-terlihat", {
        kode,
        hilangDetik: Math.round(hilang * 10) / 10,
        kaptenNama: kruKaptenNama || null,
        hidden: document.hidden,
        teman: mInst.teman instanceof Map
          ? Array.from(mInst.teman.values()).slice(0, 12).map(t => ({
              nama: t?.nama, kode: t?.kode || null, ikut: t?.ikut ? `${t.ikut.kode}-${t.ikut.kursi}` : null,
              jarak: typeof t?.x === "number" ? Math.round(Math.hypot(t.x - me.x, t.z - me.z)) : null
            }))
          : null
      });
    }
  }

  // 0b. Proteksi anti-macet "⏳ Lempar/Celup" (race condition buangIkan() & rAF throttled saat tab tidak fokus)
  function recoverDeadlockedMancingCast(mInst, { force = false } = {}) {
    if (!mInst || !mInst.kail || typeof mInst.kail.resolve !== "function") return false;
    const isClobbered = !!(
      mInst.kail.terbang &&
      ((mInst.tali && !mInst.tali.visible) || mInst.fase === "jalan")
    );
    if (!force && !isClobbered) return false;

    try {
      const resolveFn = mInst.kail.resolve;
      mInst.kail.resolve = null;
      mInst.kail.terbang = false;
      if (typeof mInst.kail.lama === "number" && mInst.kail.lama > 0) {
        mInst.kail.t = mInst.kail.lama;
      }
      if (mInst.tali) mInst.tali.visible = true;
      if (mInst.pelampung) {
        if (mInst.pelampung.position && typeof mInst.kail.x === "number" && typeof mInst.kail.z === "number") {
          mInst.pelampung.position.x = mInst.kail.x;
          mInst.pelampung.position.z = mInst.kail.z;
        }
        mInst.pelampung.visible = true;
      }
      mInst.fase = "tunggu";
      resolveFn({ x: mInst.kail.x, z: mInst.kail.z });
      console.warn("[AutoMancing] Memulihkan promise lempar/celup macet tanpa F5", {
        clobbered: isClobbered,
        forced: force,
        mode: mInst.kail.mode
      });
      return true;
    } catch (err) {
      console.warn("[AutoMancing] Gagal memulihkan lempar macet:", err);
      return false;
    }
  }

  function patchMancingCastGuard(mInst) {
    if (!mInst || mInst.__ks_cast_guard_patched) return;
    const origBuangIkan = typeof mInst.buangIkan === "function" ? mInst.buangIkan : null;
    const origLempar = typeof mInst.lempar === "function" ? mInst.lempar : null;
    if (!origBuangIkan && !origLempar) return;
    mInst.__ks_cast_guard_patched = true;

    if (origBuangIkan) {
      mInst.buangIkan = function (...args) {
        // Cegah bug game: saat selesaiIkan() selesai di tengah lemparan baru,
        // buangIkan() tidak boleh menyembunyikan tali & memanggil selesaiGulung() yang menggantung await l.lempar() selamanya.
        const castInFlight = !!(
          this.kail &&
          (this.kail.terbang || typeof this.kail.resolve === "function")
        );
        if (castInFlight) {
          if (this.ikan) {
            try {
              if (this.scene && this.ikan.g && typeof this.scene.remove === "function") {
                this.scene.remove(this.ikan.g);
              }
              if (this.ikan.g && typeof this.ikan.g.traverse === "function") {
                this.ikan.g.traverse((node) => {
                  try {
                    if (node.geometry && typeof node.geometry.dispose === "function") {
                      node.geometry.dispose();
                    }
                    if (Array.isArray(node.material)) {
                      node.material.forEach((m) => m && typeof m.dispose === "function" && m.dispose());
                    } else if (node.material && typeof node.material.dispose === "function") {
                      node.material.dispose();
                    }
                  } catch (_) {}
                });
              }
            } catch (_) {}
            this.ikan = null;
          }
          return;
        }
        return origBuangIkan.apply(this, args);
      };
    }

    if (origLempar) {
      mInst.lempar = function (...args) {
        // Selesaikan pembersihan objek ikan sebelumnya sebelum lemparan baru dimulai
        // agar tidak bentrok terutama saat Chrome tidak fokus (rAF diperlambat).
        if (this.ikan && origBuangIkan) {
          try {
            origBuangIkan.call(this);
          } catch (_) {}
        }
        const promise = origLempar.apply(this, args);
        try {
          const expectedResolve = this.kail && typeof this.kail.resolve === "function"
            ? this.kail.resolve
            : null;
          const lamaMs = typeof this.kail?.lama === "number" && this.kail.lama > 0
            ? this.kail.lama * 1000
            : 1450;
          if (expectedResolve) {
            if (this.__ks_lempar_fallback_timer) {
              clearTimeout(this.__ks_lempar_fallback_timer);
            }
            const fallbackDelayMs = Math.max(3200, Math.round(lamaMs + 1800));
            this.__ks_lempar_fallback_timer = setTimeout(() => {
              this.__ks_lempar_fallback_timer = null;
              if (this.kail && this.kail.resolve === expectedResolve) {
                recoverDeadlockedMancingCast(this, { force: true });
              }
            }, fallbackDelayMs);
          }
        } catch (_) {}
        return promise;
      };
    }
  }

  window.__KS_DIVING_DATA = {
    x: 0,
    z: -26,
    kedalaman: 0.9,
    arah: 0,
    yaw: Math.PI,
    pitch: 0,
    valid: false,
    source: "none"
  };

  let lastShellScene = null;
  let lastShellList = null;
  let lastShellDay = null;
  let lastOpenedSignature = "";

  function broadcastRealKerang(sc) {
    if (!sc || !Array.isArray(sc.kerang) || sc.kerang.length === 0) return;

    try {
      const AVOID = divingAvoid;
      const rocks = sc.dunia && Array.isArray(sc.dunia.batuBesar) ? sc.dunia.batuBesar : null;
      const floorFn = sc.dunia && typeof sc.dunia.tinggi === "function" ? (x, z) => sc.dunia.tinggi(x, z) : null;
      const reachMap = new Map();
      const realList = sc.kerang.map(item => {
        const k = item.k || {};
        const d = typeof k.d === "number" ? k.d : Math.abs(item.y || 0);
        const shellY = (typeof item.y === "number" ? item.y : -d) + 0.3;
        const reachable = !AVOID || typeof AVOID.isShellReachable !== "function" || !rocks
          ? true
          : AVOID.isShellReachable({ x: k.x ?? 0, y: shellY, z: k.z ?? 0 }, rocks, floorFn);
        if (Number.isInteger(k.i)) reachMap.set(k.i, reachable);

        return {
          i: k.i,
          x: Math.round((k.x ?? 0) * 10) / 10,
          z: Math.round((k.z ?? 0) * 10) / 10,
          d: Math.round(d * 10) / 10,
          y: item.y,
          dibuka: !!item.dibuka,
          unreachable: !reachable
        };
      });
      window.__KS_SHELL_REACHABLE = reachMap;

      lastOpenedSignature = sc.kerang.map(k => k.dibuka ? "1" : "0").join("");
      if (sc !== lastShellScene) {
        fishHunt.sessionFoundPearl = false;
        fishHunt.antiRugiActive = false;
      }
      lastShellScene = sc;
      lastShellList = sc.kerang;
      lastShellDay = sc.opts?.hari;
      window.__KS_REAL_KERANG = realList;
      window.dispatchEvent(new CustomEvent("ks_real_kerang_loaded", {
        detail: {
          hari: lastShellDay,
          kerang: realList,
          pearlShellIndex: typeof sc.mutiara?.i === "number" ? sc.mutiara.i : null
        }
      }));
      console.log("[DivingRadar] Broadcasted", realList.length, "real 3D shells (opened sig:", lastOpenedSignature.replace(/0/g, "").length, ")");
    } catch (e) {
      console.warn("[DivingRadar] Failed to extract real shells:", e);
    }
  }

  function checkAndBroadcastKerang(sc) {
    if (!sc || !Array.isArray(sc.kerang) || sc.kerang.length === 0) return;
    const sig = sc.kerang.map(k => k.dibuka ? "1" : "0").join("");
    if (sc !== lastShellScene || sc.kerang !== lastShellList || sc.opts?.hari !== lastShellDay ||
        sig !== lastOpenedSignature) {
      broadcastRealKerang(sc);
    }
  }

  // 1. Hook Object.prototype.keadaan & Object.prototype.posisi & tandaiBuka
  try {
    Object.defineProperty(Object.prototype, "keadaan", {
      configurable: true,
      enumerable: false,
      get() {
        return this.__ks_keadaan_fn;
      },
      set(fn) {
        this.__ks_keadaan_fn = function (...args) {
          const res = fn.apply(this, args);
          try {
            window.__KS_SCENE_INSTANCE = this;
            if (res && typeof res.x === "number" && typeof res.z === "number") {
              window.__KS_DIVING_DATA.x = res.x;
              window.__KS_DIVING_DATA.z = res.z;
              window.__KS_DIVING_DATA.kedalaman = typeof res.kedalaman === "number" ? res.kedalaman : (res.d || 0);
              window.__KS_DIVING_DATA.arah = typeof res.arah === "number" ? res.arah : 0;
              window.__KS_DIVING_DATA.yaw = typeof this.yaw === "number" ? this.yaw : res.arah;
              window.__KS_DIVING_DATA.pitch = typeof this.pitch === "number" ? this.pitch : 0;
              window.__KS_DIVING_DATA.valid = true;
              window.__KS_DIVING_DATA.source = "keadaan";
            }
            if (this.kerang) {
              checkAndBroadcastKerang(this);
            }
          } catch (e) {}
          return res;
        };
      }
    });

    Object.defineProperty(Object.prototype, "posisi", {
      configurable: true,
      enumerable: false,
      get() {
        return this.__ks_posisi_fn;
      },
      set(fn) {
        this.__ks_posisi_fn = function (...args) {
          const res = fn.apply(this, args);
          try {
            window.__KS_SCENE_INSTANCE = this;
            if (res && typeof res.x === "number" && typeof res.z === "number") {
              window.__KS_DIVING_DATA.x = res.x;
              window.__KS_DIVING_DATA.z = res.z;
              window.__KS_DIVING_DATA.kedalaman = typeof res.kedalaman === "number" ? res.kedalaman : 0;
              window.__KS_DIVING_DATA.arah = typeof res.arah === "number" ? res.arah : 0;
              window.__KS_DIVING_DATA.yaw = typeof this.yaw === "number" ? this.yaw : res.arah;
              window.__KS_DIVING_DATA.pitch = typeof this.pitch === "number" ? this.pitch : 0;
              window.__KS_DIVING_DATA.valid = true;
              window.__KS_DIVING_DATA.source = "posisi";
            }
            if (typeof res.h === "number" || this.perahu) {
              window.__KS_MANCING_INSTANCE = this;
              patchMancingCastGuard(this);
              const mancingData = {
                x: res.x,
                z: res.z,
                h: typeof res.h === "number" ? res.h : 0,
                laju: typeof res.laju === "number" ? res.laju : 0,
                titik: Array.isArray(this.titik) ? this.titik : [],
                others: extractOtherMancingBoats(this),
                hasSetInput: typeof this.setInput === "function",
                hasIkanAnim: !!this.ikan
              };
              window.__KS_MANCING_DATA = mancingData;
              window.dispatchEvent(new CustomEvent("ks_mancing_data_update", {
                detail: mancingData
              }));
            }
            if (this.kerang) {
              checkAndBroadcastKerang(this);
            }
          } catch (e) {}
          return res;
        };
      }
    });

    Object.defineProperty(Object.prototype, "tandaiBuka", {
      configurable: true,
      enumerable: false,
      get() {
        return this.__ks_tandaibuka_fn;
      },
      set(fn) {
        this.__ks_tandaibuka_fn = function (...args) {
          const res = fn.apply(this, args);
          try {
            if (this.kerang) checkAndBroadcastKerang(this);
          } catch (e) {}
          return res;
        };
      }
    });

    Object.defineProperty(Object.prototype, "hasilKerang", {
      configurable: true,
      enumerable: false,
      get() {
        return this.__ks_hasilkerang_fn;
      },
      set(fn) {
        this.__ks_hasilkerang_fn = function (...args) {
          const res = fn.apply(this, args);
          try {
            if (this.kerang) checkAndBroadcastKerang(this);
          } catch (e) {}
          return res;
        };
      }
    });

    // 1c. Hook TPU Scene (Rumah Mbah Rukmi & Cari Pusaka)
    Object.defineProperty(Object.prototype, "keadaanUsil", {
      configurable: true,
      enumerable: false,
      get() {
        return this.__ks_keadaan_usil_fn;
      },
      set(fn) {
        this.__ks_keadaan_usil_fn = function (...args) {
          const res = fn.apply(this, args);
          try {
            window.__KS_TPU_INSTANCE = this;
            if (res && typeof res.x === "number" && typeof res.y === "number") {
              const tpuData = {
                x: res.x,
                y: res.y,
                yaw: typeof res.yaw === "number" ? res.yaw : 0,
                diDalam: !!res.diDalam,
                sibuk: !!res.sibuk,
                jam: res.jam,
                terang: res.terang,
                geledahId: this.geledahId || null,
                bukaK: this.bukaK || 0
              };
              window.__KS_TPU_DATA = tpuData;
              window.dispatchEvent(new CustomEvent("ks_tpu_data_update", {
                detail: tpuData
              }));
            }
          } catch (e) {}
          return res;
        };
      }
    });

    // 1d. Hook Village 3D Map (Peta Desa & Auto-Ojol Mode Kendarai)
    Object.defineProperty(Object.prototype, "walkPose", {
      configurable: true,
      enumerable: false,
      get() {
        return this.__ks_walkpose_fn;
      },
      set(fn) {
        this.__ks_walkpose_fn = function (...args) {
          window.__KS_VILLAGE_INSTANCE = this;
          return fn.apply(this, args);
        };
      }
    });

    Object.defineProperty(Object.prototype, "setWalkNav", {
      configurable: true,
      enumerable: false,
      get() {
        return this.__ks_setwalknav_fn;
      },
      set(fn) {
        this.__ks_setwalknav_fn = function (...args) {
          window.__KS_VILLAGE_INSTANCE = this;
          return fn.apply(this, args);
        };
      }
    });

    Object.defineProperty(Object.prototype, "setKemudi", {
      configurable: true,
      enumerable: false,
      get() {
        return this.__ks_setkemudi_fn;
      },
      set(fn) {
        this.__ks_setkemudi_fn = function (...args) {
          window.__KS_VILLAGE_INSTANCE = this;
          return fn.apply(this, args);
        };
      }
    });
  } catch (e) {
    console.warn("[DivingRadar] Prototype hook error:", e);
  }

  // 2. React Fiber Scanner Fallback
  function scanReactFiber() {
    if (window.__KS_SCENE_INSTANCE && window.__KS_MANCING_INSTANCE && window.__KS_TPU_INSTANCE && window.__KS_VILLAGE_INSTANCE) return;

    try {
      const candidates = [
        document.querySelector('[data-testid="walk-kemudi"]'),
        document.querySelector('[data-testid="kemudi-go"]'),
        document.querySelector('[data-testid="kemudi-putar"]'),
        document.querySelector('[data-testid="walk-nav"]'),
        document.querySelector('div[aria-label*="Peta kampung"]'),
        document.querySelector('[data-testid="walk-card"]'),
        document.querySelector('[data-testid="pancing-canvas"]'),
        document.querySelector('[data-testid="pancing"]'),
        document.querySelector('[data-testid="pancing-sonar"]'),
        document.querySelector('[data-testid="pancing-gulung"]'),
        document.querySelector('[data-testid="pancing-celup"]'),
        document.querySelector('[data-testid="pancing-lempar"]'),
        document.querySelector('[data-testid="diving-dalam"]'),
        document.querySelector('[data-testid="diving-kerang-dekat"]'),
        document.querySelector('[data-testid="diving-oksigen"]'),
        document.querySelector('[data-testid="jelajah-tpu"]'),
        document.querySelector('[data-testid="tpu-canvas"]'),
        document.querySelector('canvas')
      ];

      for (let el of candidates) {
        if (!el) continue;
        const key = Object.keys(el).find(k => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
        if (!key) continue;

        let fiber = el[key];
        let depth = 0;
        while (fiber && depth++ < 40) {
          let hook = fiber.memoizedState;
          while (hook) {
            const s = hook.memoizedState;
            if (s && s.current) {
              const inst = s.current;
              // 1. Diving Scene Instance
              if (!window.__KS_SCENE_INSTANCE && inst.p && typeof inst.p.x === "number") {
                window.__KS_SCENE_INSTANCE = inst;
                window.__KS_DIVING_DATA.x = inst.p.x;
                window.__KS_DIVING_DATA.z = inst.p.z;
                window.__KS_DIVING_DATA.kedalaman = Math.max(0, -inst.p.y - 0.35);
                window.__KS_DIVING_DATA.arah = inst.hadap || 0;
                window.__KS_DIVING_DATA.yaw = typeof inst.yaw === "number" ? inst.yaw : (inst.hadap || 0);
                window.__KS_DIVING_DATA.valid = true;
                window.__KS_DIVING_DATA.source = "fiber_ref";
                broadcastRealKerang(inst);
              }
              // 2. Mancing Ship Engine (Class H) Instance
              if (!window.__KS_MANCING_INSTANCE && typeof inst.posisi === "function" && (inst.perahu || typeof inst.laju === "number" || typeof inst.h === "number")) {
                window.__KS_MANCING_INSTANCE = inst;
                patchMancingCastGuard(inst);
                const pos = inst.posisi();
                const mancingData = {
                  x: pos.x,
                  z: pos.z,
                  h: pos.h,
                  laju: pos.laju,
                  titik: Array.isArray(inst.titik) ? inst.titik : [],
                  others: extractOtherMancingBoats(inst),
                  hasSetInput: typeof inst.setInput === "function",
                  hasIkanAnim: !!inst.ikan
                };
                window.__KS_MANCING_DATA = mancingData;
                window.dispatchEvent(new CustomEvent("ks_mancing_data_update", {
                  detail: mancingData
                }));
                console.log("[DivingRadar] Mancing Ship Engine hooked successfully via Fiber!", mancingData);
              }
              // 3. TPU Scene Instance
              if (!window.__KS_TPU_INSTANCE && inst.me && typeof inst.me.x === "number") {
                window.__KS_TPU_INSTANCE = inst;
                const tpuData = {
                  x: inst.me.x,
                  y: inst.me.y,
                  yaw: typeof inst.yaw === "number" ? inst.yaw : 0,
                  geledahId: inst.geledahId || null,
                  bukaK: inst.bukaK || 0
                };
                window.__KS_TPU_DATA = tpuData;
                window.dispatchEvent(new CustomEvent("ks_tpu_data_update", {
                  detail: tpuData
                }));
                console.log("[DivingRadar] TPU Scene Instance hooked successfully via Fiber!", tpuData);
              }
              // 4. Village Scene Renderer Instance (Peta 3D Desa & Auto-Ojol Kendara)
              if (!window.__KS_VILLAGE_INSTANCE && inst && (
                typeof inst.setKemudi === "function" ||
                (inst.kind === "three" && inst.walk) ||
                (typeof inst.walkPose === "function" && inst.scene)
              )) {
                window.__KS_VILLAGE_INSTANCE = inst;
                console.log("[AutoOjol] Village 3D Scene Instance hooked via Fiber!", inst);
              }
            }
            hook = hook.next;
          }
          fiber = fiber.return;
        }
      }
    } catch (e) {}
  }

  // Pemindaian fiber mahal (puluhan querySelector + penelusuran fiber) dan biasanya
  // selalu ada instance yang belum ketemu karena pemain hanya membuka satu mode.
  // Pindai cepat (50ms) beberapa detik setelah pindah rute, lalu melambat.
  const FIBER_SCAN_FAST_MS = 50;
  const FIBER_SCAN_SLOW_MS = 1000;
  const FIBER_SCAN_FAST_WINDOW_MS = 6000;
  let fiberScanLastAt = -Infinity;
  let fiberScanFastUntil = 0;
  let fiberScanPath = null;
  function maybeScanReactFiber() {
    const now = performance.now();
    const path = (window.location && window.location.pathname) || "";
    if (path !== fiberScanPath) {
      fiberScanPath = path;
      fiberScanFastUntil = now + FIBER_SCAN_FAST_WINDOW_MS;
    }
    if (document.hidden) return;
    const interval = now < fiberScanFastUntil ? FIBER_SCAN_FAST_MS : FIBER_SCAN_SLOW_MS;
    if (now - fiberScanLastAt < interval) return;
    fiberScanLastAt = now;
    scanReactFiber();
  }

  // 3. Polling loop untuk sinkronisasi live data (50ms)
  setInterval(() => {
    // 3a. Diving scene live update
    if (window.__KS_SCENE_INSTANCE) {
      try {
        const sc = window.__KS_SCENE_INSTANCE;
        if (sc.p) {
          window.__KS_DIVING_DATA.x = sc.p.x;
          window.__KS_DIVING_DATA.z = sc.p.z;
          window.__KS_DIVING_DATA.kedalaman = Math.max(0, -sc.p.y - 0.35);
          window.__KS_DIVING_DATA.arah = typeof sc.hadap === "number" ? sc.hadap : (sc.yaw || 0);
          window.__KS_DIVING_DATA.yaw = typeof sc.yaw === "number" ? sc.yaw : (sc.hadap || 0);
          window.__KS_DIVING_DATA.valid = true;
          window.__KS_DIVING_DATA.source = "direct_scene";
        }
        if (sc.kerang) {
          checkAndBroadcastKerang(sc);
        }
        if (sc.tangkapan && Array.isArray(sc.tangkapan.ekor)) {
          const ekor = sc.tangkapan.ekor;
          let hariIni = 0;
          for (let i = 0; i < ekor.length; i++) {
            if (ekor[i] && ekor[i].sudah) hariIni++;
          }
          const tasCount = document.querySelectorAll('[data-testid="diving-tas-jual"]').length;
          const HUNT = divingHunt;
          const spawns = HUNT && typeof HUNT.summarizeFishSpawns === "function"
            ? HUNT.summarizeFishSpawns(extractFishList(sc))
            : [];
          window.__KS_DIVING_DATA.tangkapan = {
            hariIni,
            perHari: 12,
            tasCount,
            tasMaks: 12,
            total: ekor.length,
            spawns
          };
        }
        window.__KS_DIVING_DATA.liveAction = computeLiveAction(sc);
        updateRouteLine3D(sc);
        patchFastSwim(sc);
      } catch (e) {}
    }

    // 3b. Mancing ship engine live update
    if (window.__KS_MANCING_INSTANCE) {
      try {
        const mInst = window.__KS_MANCING_INSTANCE;
        watchNumpangCaptain(mInst);
        patchMancingCastGuard(mInst);
        recoverDeadlockedMancingCast(mInst, { force: false });
        const pos = mInst.posisi();
        const mData = {
          x: pos.x,
          z: pos.z,
          h: pos.h,
          laju: pos.laju,
          titik: Array.isArray(mInst.titik) ? mInst.titik : (window.__KS_MANCING_DATA?.titik || []),
          others: extractOtherMancingBoats(mInst),
          hasSetInput: typeof mInst.setInput === "function",
          hasIkanAnim: !!mInst.ikan
        };
        window.__KS_MANCING_DATA = mData;
        window.dispatchEvent(new CustomEvent("ks_mancing_data_update", {
          detail: mData
        }));
      } catch (e) {}
    }

    // 3c. TPU scene live update
    if (window.__KS_TPU_INSTANCE) {
      try {
        const tInst = window.__KS_TPU_INSTANCE;
        if (tInst.me) {
          const tpuData = {
            x: tInst.me.x,
            y: tInst.me.y,
            yaw: typeof tInst.yaw === "number" ? tInst.yaw : 0,
            geledahId: tInst.geledahId || null,
            bukaK: tInst.bukaK || 0
          };
          window.__KS_TPU_DATA = tpuData;
          window.dispatchEvent(new CustomEvent("ks_tpu_data_update", {
            detail: tpuData
          }));
        }
      } catch (e) {}
    }

    if (!window.__KS_SCENE_INSTANCE || !window.__KS_MANCING_INSTANCE || !window.__KS_TPU_INSTANCE || !window.__KS_VILLAGE_INSTANCE) {
      maybeScanReactFiber();
    }

    window.dispatchEvent(new CustomEvent("ks_diving_tick", {
      detail: window.__KS_DIVING_DATA
    }));
  }, 50);

  // 3c. Direct Engine Steering Handler untuk Kapal Mancing
  window.addEventListener("ks_mancing_steer", (e) => {
    const { gas, belok } = e.detail || {};
    const mInst = window.__KS_MANCING_INSTANCE;
    if (mInst) {
      try {
        const g = typeof gas === "number" ? Math.max(-1, Math.min(1, gas)) : 0;
        const b = typeof belok === "number" ? Math.max(-1, Math.min(1, belok)) : 0;
        if (typeof mInst.setInput === "function") {
          mInst.setInput({ gas: g, belok: b });
          // Bersihkan keys agar tidak bertabrakan dengan analog setInput
          if (mInst.keys && typeof mInst.keys.delete === "function") {
            mInst.keys.delete("w");
            mInst.keys.delete("a");
            mInst.keys.delete("d");
          }
        } else if (mInst.keys) {
          if (g > 0.05) mInst.keys.add("w");
          else mInst.keys.delete("w");

          if (b > 0.05) {
            mInst.keys.add("a");
            mInst.keys.delete("d");
          } else if (b < -0.05) {
            mInst.keys.add("d");
            mInst.keys.delete("a");
          } else {
            mInst.keys.delete("a");
            mInst.keys.delete("d");
          }
        }
      } catch (err) {}
    }
  });

  // 3c-2. Pemulihan otomatis saat tombol Lempar/Celup terkunci karena animasi 3D macet / rAF dijeda
  window.addEventListener("ks_mancing_recover_cast", () => {
    const mInst = window.__KS_MANCING_INSTANCE;
    if (mInst) {
      recoverDeadlockedMancingCast(mInst, { force: true });
    }
  });

  // 3d. Direct Stick, Teleport & Geledah Handler untuk TPU & Rumah Mbah Rukmi
  window.addEventListener("ks_tpu_set_stick", (e) => {
    const { turn, forward } = e.detail || {};
    const tInst = window.__KS_TPU_INSTANCE;
    if (tInst) {
      try {
        if (typeof tInst.setStick === "function") {
          tInst.setStick(turn || 0, forward || 0);
        }
      } catch (err) {}
    }
  });

  window.addEventListener("ks_tpu_teleport", (e) => {
    const { x, y, h } = e.detail || {};
    const tInst = window.__KS_TPU_INSTANCE;
    if (tInst && typeof tInst.teleport === "function" && typeof x === "number" && typeof y === "number") {
      try {
        tInst.teleport(x, y, typeof h === "number" ? h : null);
      } catch (err) {}
    }
  });

  // 4. Fitur Auto-Pilot Berenang & Buka Otomatis
  let autopilot = {
    active: false,
    target: null,
    autoOpen: true,
    autoChain: true,
    phase: "swim",      // swim | open
    opener: null,       // diving-open.ts: mesin buka kerang untuk target aktif
    lockedSince: 0,
    lastSnapAt: 0,
    guardUntil: 0,      // penjaga hiu aktif sampai waktu ini (performance.now) walau auto-pilot jeda
    lastShellOpenedAt: 0,
    lastShellPos: null
  };

  // 4b. Fitur Berburu Ikan Sekalian (diving-hunt.ts)
  let fishHunt = {
    enabled: (() => { try { return localStorage.getItem("ks_diving_fish_hunt") === "1"; } catch (e) { return false; } })(),
    mode: (() => { try { return localStorage.getItem("ks_diving_fish_mode") === "all" ? "all" : "near_route"; } catch (e) { return "near_route"; } })(),
    force: (() => { try { return localStorage.getItem("ks_diving_fish_force") === "1"; } catch (e) { return false; } })(),
    antiRugi: (() => { try { return localStorage.getItem("ks_diving_anti_rugi") === "1"; } catch (e) { return false; } })(),
    antiRugiActive: false,
    sessionFoundPearl: false,
    target: null,
    startedAt: 0,
    lastCatchAt: 0,
    skipped: new Set(),
    remainingShells: []
  };

  window.addEventListener("ks_fish_hunt_config", (e) => {
    const d = e.detail || {};
    if (typeof d.enabled === "boolean") fishHunt.enabled = d.enabled;
    if (d.mode === "all" || d.mode === "near_route") fishHunt.mode = d.mode;
    if (typeof d.force === "boolean") fishHunt.force = d.force;
    if (typeof d.antiRugi === "boolean") {
      fishHunt.antiRugi = d.antiRugi;
      if (!d.antiRugi) fishHunt.antiRugiActive = false;
    }
    if (Array.isArray(d.remainingShells)) fishHunt.remainingShells = d.remainingShells;
    if (!fishHunt.enabled && !fishHunt.antiRugiActive) fishHunt.target = null;
  });

  // 4b-2. Wallhack Ikan & Kerang: 2D ESP Overlay + 3D Chams (default OFF)
  const fishWallhackState = {
    esp2d: false,
    chams3d: false,
    filter: "all"
  };
  const shellWallhackState = {
    esp2d: false
  };

  function matchesFishWallhack(fish, filterMode) {
    const HUNT = divingHunt;
    if (HUNT && typeof HUNT.matchesFishWallhackFilter === "function") {
      return HUNT.matchesFishWallhackFilter(fish, filterMode);
    }
    if (!fish || fish.sudah || fish.diambil) return false;
    if (!filterMode || filterMode === "all") return true;
    const cara = fish.cara || (fish.j && fish.j.cara) || "";
    const jenis = fish.jenis || (fish.j && fish.j.id) || "";
    if (filterMode === "tombak") return cara === "tombak";
    if (filterMode === "tangan") return cara === "tangan";
    if (filterMode === "mahal") return jenis === "barakuda" || jenis === "kerapu" || jenis === "udang";
    return true;
  }

  function projectFishWorldToScreen(sc, worldPos, width, height) {
    if (!sc || !sc.cam || !worldPos || !sc.cam.position) return null;
    try {
      const Ctor = sc.cam.position.constructor;
      const v = new Ctor(worldPos.x, worldPos.y, worldPos.z);
      if (typeof v.project !== "function") return null;

      if (typeof sc.cam.getWorldDirection === "function") {
        const dir = new Ctor();
        sc.cam.getWorldDirection(dir);
        const dx = worldPos.x - sc.cam.position.x;
        const dy = worldPos.y - sc.cam.position.y;
        const dz = worldPos.z - sc.cam.position.z;
        if (dx * dir.x + dy * dir.y + dz * dir.z <= 0.1) return null;
      }

      v.project(sc.cam);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z) || v.z > 1) {
        return null;
      }
      return {
        x: (v.x * 0.5 + 0.5) * width,
        y: (-v.y * 0.5 + 0.5) * height
      };
    } catch {
      return null;
    }
  }

  function ensureFishEspCanvas(targetCanvas) {
    let overlay = document.getElementById("ks-diving-fish-esp-overlay");
    if (!overlay) {
      overlay = document.createElement("canvas");
      overlay.id = "ks-diving-fish-esp-overlay";
      overlay.style.cssText = [
        "position:fixed",
        "pointer-events:none",
        "z-index:2147483639",
        "display:none"
      ].join(";");
      document.body.appendChild(overlay);
    }
    if (!targetCanvas) {
      overlay.style.display = "none";
      return null;
    }
    const rect = targetCanvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) {
      overlay.style.display = "none";
      return null;
    }
    overlay.style.display = "block";
    overlay.style.left = `${rect.left}px`;
    overlay.style.top = `${rect.top}px`;
    overlay.style.width = `${rect.width}px`;
    overlay.style.height = `${rect.height}px`;
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w;
      overlay.height = h;
    }
    return { overlay, w, h };
  }

  function hideFishEspCanvas() {
    const overlay = document.getElementById("ks-diving-fish-esp-overlay");
    if (overlay) {
      const ctx = overlay.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
      overlay.style.display = "none";
    }
  }

  function getFishEspColor(e, isTarget) {
    if (e.kaburT > 0) return "#ef4444";
    if (isTarget) return "#4ade80";
    const id = e.j && e.j.id;
    if (id === "barakuda") return "#f97316";
    if (id === "kerapu" || id === "udang") return "#facc15";
    if (id === "kakap" || id === "baronang" || id === "kepiting") return "#22d3ee";
    return "#c084fc";
  }

  function renderShellEsp2D(sc, ctx, w, h) {
    if (!shellWallhackState.esp2d || !sc || !Array.isArray(sc.kerang)) return;
    const activeShellId = autopilot.active && autopilot.target && !autopilot.target.fishOnly
      ? autopilot.target.i
      : null;
    const reachMap = window.__KS_SHELL_REACHABLE instanceof Map ? window.__KS_SHELL_REACHABLE : null;

    for (let i = 0; i < sc.kerang.length; i++) {
      const item = sc.kerang[i];
      if (!item || item.dibuka) continue;
      const k = item.k || {};
      const sx = k.x ?? 0;
      const sy = (typeof item.y === "number" ? item.y : -(k.d || 1)) + 0.3;
      const sz = k.z ?? 0;

      const pCenter = projectFishWorldToScreen(sc, { x: sx, y: sy, z: sz }, w, h);
      const pTop = projectFishWorldToScreen(sc, { x: sx, y: sy + 0.5, z: sz }, w, h);
      if (!pCenter && !pTop) continue;

      const anchor = pCenter || pTop;
      const dist = Math.round(Math.hypot(sx - sc.p.x, sy - sc.p.y, sz - sc.p.z));
      const d = typeof k.d === "number" ? k.d : Math.abs(item.y || 0);
      const isTarget = activeShellId !== null && activeShellId === k.i;
      const isUnreachable = reachMap ? reachMap.get(k.i) === false : false;

      let color = "#64748b";
      let icon = "🐚";
      if (isUnreachable) color = "#ef4444";
      else if (isTarget) color = "#38bdf8";
      else if (d >= 40) { color = "#c084fc"; icon = "💎"; }
      else if (d >= 18) { color = "#facc15"; icon = "🟡"; }

      const boxH = pCenter && pTop
        ? Math.max(16, Math.min(120, Math.abs(pCenter.y - pTop.y) * 2.1))
        : Math.max(14, Math.min(90, 520 / Math.max(3, dist)));
      const boxW = boxH * 1.25;
      const bx = anchor.x - boxW / 2;
      const by = anchor.y - boxH / 2;

      ctx.strokeStyle = color;
      ctx.lineWidth = isTarget ? 2.2 : 1.5;
      ctx.strokeRect(bx, by, boxW, boxH);

      ctx.fillStyle = isUnreachable ? "#ef4444" : (dist <= 3.2 ? "#4ade80" : color);
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 3, 0, Math.PI * 2);
      ctx.fill();

      const suffix = isUnreachable ? " [BATU]" : isTarget ? " [TARGET]" : "";
      const label = `${icon} #${k.i} · ${dist}m${suffix}`;
      ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
      const tw = ctx.measureText(label).width;
      const lx = anchor.x - tw / 2 - 4;
      const ly = by - 17;
      ctx.fillStyle = "rgba(6, 17, 26, 0.78)";
      ctx.fillRect(lx, ly, tw + 8, 15);
      ctx.fillStyle = color;
      ctx.fillText(label, lx + 4, ly + 11);
    }
  }

  function renderFishEsp2D(sc) {
    const anyEsp = fishWallhackState.esp2d || shellWallhackState.esp2d;
    if (!anyEsp || !sc || !sc.cam || !sc.p) {
      hideFishEspCanvas();
      return;
    }
    const targetCanvas = sc.renderer?.domElement || document.querySelector("canvas");
    const info = ensureFishEspCanvas(targetCanvas);
    if (!info) return;
    const { overlay, w, h } = info;
    const ctx = overlay.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    if (typeof sc.cam.updateMatrixWorld === "function") {
      sc.cam.updateMatrixWorld();
    }

    if (shellWallhackState.esp2d) {
      renderShellEsp2D(sc, ctx, w, h);
    }

    if (!fishWallhackState.esp2d || !sc.tangkapan || !Array.isArray(sc.tangkapan.ekor)) {
      return;
    }

    const activeTargetId = fishHunt.enabled && fishHunt.target ? fishHunt.target.i : null;
    const ekor = sc.tangkapan.ekor;

    for (let i = 0; i < ekor.length; i++) {
      const e = ekor[i];
      if (!e || !e.t || !e.j || !e.pos) continue;
      if (!matchesFishWallhack(e, fishWallhackState.filter)) continue;

      const halfH = Math.max(0.22, (e.t.panjang || 0.4) * 0.45);
      const centerPos = { x: e.pos.x, y: e.pos.y, z: e.pos.z };
      const topPos = { x: e.pos.x, y: e.pos.y + halfH, z: e.pos.z };

      const pCenter = projectFishWorldToScreen(sc, centerPos, w, h);
      const pTop = projectFishWorldToScreen(sc, topPos, w, h);
      if (!pCenter && !pTop) continue;

      const anchor = pCenter || pTop;
      const dist = Math.round(Math.hypot(e.pos.x - sc.p.x, e.pos.y - sc.p.y, e.pos.z - sc.p.z));
      const isTarget = activeTargetId !== null && activeTargetId === e.t.i;
      const isFleeing = e.kaburT > 0;
      const color = getFishEspColor(e, isTarget);

      const boxH = pCenter && pTop
        ? Math.max(16, Math.min(140, Math.abs(pCenter.y - pTop.y) * 2.2))
        : Math.max(14, Math.min(100, 600 / Math.max(3, dist)));
      const boxW = boxH * 1.4;
      const bx = anchor.x - boxW / 2;
      const by = anchor.y - boxH / 2;

      ctx.strokeStyle = color;
      ctx.lineWidth = isTarget || isFleeing ? 2 : 1.5;
      ctx.strokeRect(bx, by, boxW, boxH);

      // Dot tengah: hijau jika dalam jangkauan tangkap, merah jika kabur, kuning jika di luar jangkauan
      const reachM = e.j.cara === "tangan" ? 2.2 : 7.0;
      ctx.fillStyle = isFleeing ? "#ef4444" : (dist <= reachM ? "#4ade80" : "#fbbf24");
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 3, 0, Math.PI * 2);
      ctx.fill();

      const icon = e.j.cara === "tangan" ? "✋" : "🐟";
      const statusSuffix = isFleeing ? " [KABUR]" : isTarget ? " [TARGET]" : "";
      const label = `${icon} ${e.j.nama || e.j.id} ${dist}m${statusSuffix}`;
      ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
      const tw = ctx.measureText(label).width;
      const lx = anchor.x - tw / 2 - 4;
      const ly = by - 17;
      ctx.fillStyle = "rgba(6, 17, 26, 0.78)";
      ctx.fillRect(lx, ly, tw + 8, 15);
      ctx.fillStyle = color;
      ctx.fillText(label, lx + 4, ly + 11);
    }
  }

  const fishOrigObjProps = new WeakMap();
  const fishOrigMatProps = new WeakMap();
  const fishChamsModifiedNodes = new Set();

  function restoreFishChamsNode(node) {
    const objSaved = fishOrigObjProps.get(node);
    if (objSaved) {
      node.renderOrder = objSaved.renderOrder;
      node.frustumCulled = objSaved.frustumCulled;
      fishOrigObjProps.delete(node);
    }
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat) continue;
      const matSaved = fishOrigMatProps.get(mat);
      if (matSaved) {
        mat.depthTest = matSaved.depthTest;
        mat.fog = matSaved.fog;
        if (mat.emissive && matSaved.emissive && typeof mat.emissive.copy === "function") {
          mat.emissive.copy(matSaved.emissive);
        }
        if (typeof matSaved.emissiveIntensity === "number") {
          mat.emissiveIntensity = matSaved.emissiveIntensity;
        }
        mat.needsUpdate = true;
        fishOrigMatProps.delete(mat);
      }
    }
    fishChamsModifiedNodes.delete(node);
  }

  function applyFishChamsNode(node) {
    if (!node || !node.isMesh || !node.material) return;
    if (!fishOrigObjProps.has(node)) {
      fishOrigObjProps.set(node, {
        renderOrder: node.renderOrder,
        frustumCulled: node.frustumCulled
      });
    }
    node.renderOrder = 999;
    node.frustumCulled = false;

    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (!fishOrigMatProps.has(mat)) {
        fishOrigMatProps.set(mat, {
          depthTest: mat.depthTest,
          fog: mat.fog,
          emissive: mat.emissive && typeof mat.emissive.clone === "function" ? mat.emissive.clone() : null,
          emissiveIntensity: mat.emissiveIntensity
        });
        mat.needsUpdate = true;
      }
      mat.depthTest = false;
      mat.fog = false;
    }
    fishChamsModifiedNodes.add(node);
  }

  function syncFishChams3D(sc) {
    if (!fishWallhackState.chams3d || !sc || !sc.tangkapan || !Array.isArray(sc.tangkapan.ekor)) {
      if (fishChamsModifiedNodes.size > 0) {
        for (const node of Array.from(fishChamsModifiedNodes)) {
          restoreFishChamsNode(node);
        }
      }
      return;
    }

    const activeNodes = new Set();
    const ekor = sc.tangkapan.ekor;
    for (let i = 0; i < ekor.length; i++) {
      const e = ekor[i];
      if (!e || !e.g || typeof e.g.traverse !== "function") continue;
      if (!matchesFishWallhack(e, fishWallhackState.filter)) continue;
      e.g.traverse((node) => {
        if (node.isMesh && node.material) {
          activeNodes.add(node);
          applyFishChamsNode(node);
        }
      });
    }

    for (const node of Array.from(fishChamsModifiedNodes)) {
      if (!activeNodes.has(node)) {
        restoreFishChamsNode(node);
      }
    }
  }

  let fishWallhackRafRunning = false;
  function renderFishWallhackLoop() {
    const active = fishWallhackState.esp2d || fishWallhackState.chams3d || shellWallhackState.esp2d;
    const sc = window.__KS_SCENE_INSTANCE;
    renderFishEsp2D(sc);
    syncFishChams3D(sc);
    if (active && typeof requestAnimationFrame === "function") {
      requestAnimationFrame(renderFishWallhackLoop);
    } else {
      fishWallhackRafRunning = false;
    }
  }

  window.addEventListener("ks_fish_wallhack_config", (e) => {
    const d = e.detail || {};
    if (typeof d.esp2d === "boolean") fishWallhackState.esp2d = d.esp2d;
    if (typeof d.chams3d === "boolean") fishWallhackState.chams3d = d.chams3d;
    if (typeof d.filter === "string") fishWallhackState.filter = d.filter;
    const sc = window.__KS_SCENE_INSTANCE;
    renderFishEsp2D(sc);
    syncFishChams3D(sc);
    if ((fishWallhackState.esp2d || fishWallhackState.chams3d || shellWallhackState.esp2d) && !fishWallhackRafRunning && typeof requestAnimationFrame === "function") {
      fishWallhackRafRunning = true;
      requestAnimationFrame(renderFishWallhackLoop);
    }
  });

  window.addEventListener("ks_shell_wallhack_config", (e) => {
    const d = e.detail || {};
    if (typeof d.esp2d === "boolean") shellWallhackState.esp2d = d.esp2d;
    const sc = window.__KS_SCENE_INSTANCE;
    renderFishEsp2D(sc);
    if ((fishWallhackState.esp2d || fishWallhackState.chams3d || shellWallhackState.esp2d) && !fishWallhackRafRunning && typeof requestAnimationFrame === "function") {
      fishWallhackRafRunning = true;
      requestAnimationFrame(renderFishWallhackLoop);
    }
  });

  // 4c. Garis Rute 3D (pita tebal 3D) langsung di scene Three.js
  let routeLine3D = {
    enabled: (() => { try { return localStorage.getItem("ks_diving_route_3d") !== "0"; } catch (e) { return true; } })(),
    line: null,
    arr: null,
    maxVertices: 96 * 12,
    halfWidth: 0.24,
    lastUpdateAt: 0,
    selectedShell: null
  };

  window.addEventListener("ks_route_line_config", (e) => {
    const d = e.detail || {};
    if (typeof d.enabled === "boolean") routeLine3D.enabled = d.enabled;
    if ("selectedShell" in d) routeLine3D.selectedShell = d.selectedShell || null;
    if (!routeLine3D.enabled && routeLine3D.line) {
      routeLine3D.line.visible = false;
    }
  });

  // 4d. Mode Berenang Cepat (preset 1x / 1.5x / 2x / 3x) & Teleport Instan
  const VALID_SWIM_SPEEDS = new Set([1, 1.5, 2, 3]);
  let swimSpeedMult = (() => {
    try {
      const s = Number(localStorage.getItem("ks_diving_swim_speed"));
      return VALID_SWIM_SPEEDS.has(s) ? s : 1;
    } catch (e) { return 1; }
  })();
  let teleportEnabled = (() => {
    try { return localStorage.getItem("ks_diving_teleport") === "1"; } catch (e) { return false; }
  })();

  window.addEventListener("ks_swim_speed_config", (e) => {
    const m = Number(e.detail && e.detail.mult);
    if (VALID_SWIM_SPEEDS.has(m)) {
      swimSpeedMult = m;
    }
  });

  window.addEventListener("ks_teleport_config", (e) => {
    teleportEnabled = !!(e.detail && e.detail.enabled);
  });

  function isOpeningRangeInsideRock(sc, x, y, z, range) {
    const rocks = sc && sc.dunia && sc.dunia.batuBesar;
    if (!Array.isArray(rocks)) return false;
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      if (!r || typeof r.x !== "number") continue;
      const d = Math.hypot(x - r.x, y - r.y, z - r.z);
      // Game memakai radius batu + 0,45 m untuk posisi penyelam.
      if (d + range <= r.r + 0.45) return true;
    }
    return false;
  }

  function teleportTo(sc, tx, ty, tz) {
    if (!sc || !sc.p) return;
    let x = Math.max(-318, Math.min(318, tx));
    let z = Math.max(-638, Math.min(-8, tz));
    const apung = sc.pen && typeof sc.pen.apung === "number" ? sc.pen.apung : -0.15;
    let y = Math.min(apung, ty);
    const rocks = sc.dunia && sc.dunia.batuBesar;
    if (Array.isArray(rocks)) {
      for (let i = 0; i < rocks.length; i++) {
        const r = rocks[i];
        if (!r || typeof r.x !== "number") continue;
        const dx = x - r.x, dy = y - r.y, dz = z - r.z;
        const d = Math.hypot(dx, dy, dz);
        const minR = r.r + 0.65;
        if (d < minR) {
          if (d > 1e-4) {
            const s = minR / d;
            x = r.x + dx * s;
            y = r.y + dy * s;
            z = r.z + dz * s;
          } else {
            y = r.y + minR;
          }
        }
      }
    }
    x = Math.max(-318, Math.min(318, x));
    z = Math.max(-638, Math.min(-8, z));
    const floorY = sc.dunia && typeof sc.dunia.tinggi === "function" ? sc.dunia.tinggi(x, z) : -60;
    y = Math.min(apung, Math.max(floorY + 0.55, y));
    sc.p.set(x, y, z);
    if (sc.v && typeof sc.v.set === "function") sc.v.set(0, 0, 0);
  }

  function patchFastSwim(sc) {
    if (!sc || sc.__ksFastSwimPatched || typeof sc.gerakPemain !== "function") return;
    const orig = sc.gerakPemain;
    sc.__ksFastSwimPatched = true;
    sc.gerakPemain = function (dt, t) {
      let mult = swimSpeedMult;
      if (mult > 1 && fishHunt.enabled && fishHunt.target && sc.p) {
        const ft = fishHunt.target;
        const dFish = Math.hypot(ft.x - sc.p.x, (ft.y || 0) - sc.p.y, ft.z - sc.p.z);
        if (dFish <= 6.5) mult = 1; // perlambat dekat ikan agar tidak kabur (kabur_m = 5m)
      }
      const effDt = mult > 1 ? Math.min(0.25, dt * mult) : dt;
      return orig.call(this, effDt, t);
    };
  }

  function ensureRouteLine3D(sc) {
    if (routeLine3D.line && routeLine3D.line.parent === sc.scene) return routeLine3D.line;
    if (!sc || !sc.scene || !sc.tangkapan || !sc.tangkapan.tali || !sc.tangkapan.batang) return null;
    try {
      const refLine = sc.tangkapan.tali;
      const refMesh = sc.tangkapan.batang;
      const refPosAttr = refLine.geometry && refLine.geometry.getAttribute && refLine.geometry.getAttribute("position");
      if (!refPosAttr) return null;
      const MeshCtor = refMesh.constructor;
      const GeomCtor = refLine.geometry.constructor;
      const AttrCtor = refPosAttr.constructor;
      const MatCtor = refMesh.material.constructor;

      const arr = new Float32Array(routeLine3D.maxVertices * 3);
      const geom = new GeomCtor();
      geom.setAttribute("position", new AttrCtor(arr, 3));
      const mat = new MatCtor({
        color: 0xff2d2d,
        emissive: 0xff2d2d,
        side: 2,
        transparent: true,
        opacity: 0.88,
        depthTest: false
      });
      const mesh = new MeshCtor(geom, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 999;
      mesh.visible = false;
      sc.scene.add(mesh);

      routeLine3D.line = mesh;
      routeLine3D.arr = arr;
      return mesh;
    } catch (e) {
      return null;
    }
  }

  function updateRouteLine3D(sc) {
    const now = performance.now();
    if (now - routeLine3D.lastUpdateAt < 180) return;
    routeLine3D.lastUpdateAt = now;

    if (!routeLine3D.enabled || !sc || !sc.p || sc.permukaan) {
      if (routeLine3D.line) routeLine3D.line.visible = false;
      return;
    }
    const ROUTE = divingRoute;
    if (!ROUTE || typeof ROUTE.buildRoutePoints3D !== "function" || typeof ROUTE.buildRouteRibbonVertices !== "function") return;

    const mesh = ensureRouteLine3D(sc);
    if (!mesh || !routeLine3D.arr) return;

    const pts = ROUTE.buildRoutePoints3D({
      playerPos: sc.p,
      fishTarget: fishHunt.enabled ? fishHunt.target : null,
      shellTarget: autopilot.active ? autopilot.target : routeLine3D.selectedShell,
      remainingShells: fishHunt.remainingShells,
      rocks: sc.dunia && sc.dunia.batuBesar,
      floorFn: sc.dunia && typeof sc.dunia.tinggi === "function" ? (x, z) => sc.dunia.tinggi(x, z) : null
    });

    const vertexCount = ROUTE.buildRouteRibbonVertices(pts, routeLine3D.halfWidth, routeLine3D.arr, routeLine3D.maxVertices);
    if (vertexCount < 12) {
      mesh.visible = false;
      return;
    }
    mesh.geometry.setDrawRange(0, vertexCount);
    const posAttr = mesh.geometry.getAttribute("position");
    if (posAttr) posAttr.needsUpdate = true;
    mesh.visible = true;
  }

  function extractFishList(sc) {
    const ekor = sc && sc.tangkapan && Array.isArray(sc.tangkapan.ekor) ? sc.tangkapan.ekor : [];
    const list = [];
    for (let i = 0; i < ekor.length; i++) {
      const e = ekor[i];
      if (!e || !e.t || !e.j || !e.pos) continue;
      list.push({
        i: e.t.i,
        jenis: e.j.id,
        nama: e.j.nama,
        cara: e.j.cara,
        x: e.pos.x,
        y: e.pos.y,
        z: e.pos.z,
        d: Math.max(0, -e.pos.y),
        sudah: !!e.sudah
      });
    }
    return list;
  }

  function computeLiveAction(sc) {
    if (!sc || !sc.p) return "⏸️ Menunggu scene diving...";
    if (sc.tertangkap) return "🦈 Tertangkap hiu!";
    if (sc.kunci) return "🔒 Kontrol dikunci game";
    if (lastSharkMode === "flee") return "🦈 Kabur dari hiu! Naik ke < 6 m";
    if (lastSharkMode === "hide") return "🦈 Sembunyi dari hiu di zona aman";
    if (!autopilot.active) return "⏸️ Idle (Auto-Pilot tidak aktif)";
    const t = autopilot.target;
    if (autopilot.phase === "open" && t) {
      const st = autopilot.opener && autopilot.opener.state;
      if (st && (st.state === "settle" || st.state === "backoff")) {
        const rem = Math.max(0, Math.ceil((st.settleUntil - performance.now()) / 1000));
        if (rem > 0) return `⏳ Jeda tempuh ${rem} dtk sebelum buka Kerang #${t.i}`;
      }
      return `🐚 Membuka Kerang #${t.i}...`;
    }
    if (fishHunt.enabled && fishHunt.target) {
      const f = fishHunt.target;
      const d = Math.hypot(f.x - sc.p.x, (f.y || 0) - sc.p.y, f.z - sc.p.z).toFixed(1);
      const actLabel = f.cara === "tangan" ? "Menangkap" : "Memburu";
      const prefix = fishHunt.antiRugiActive ? "🛡️ Anti Rugi:" : "🐟";
      return `${prefix} ${actLabel} ${f.nama || f.jenis} (${d} m)`;
    }
    if (t && !t.fishOnly) {
      const d = Math.hypot((t.x || 0) - sc.p.x, (t.z || 0) - sc.p.z, -(t.d || 0) - sc.p.y).toFixed(1);
      const spd = teleportEnabled ? "✨ Teleport" : (swimSpeedMult > 1 ? `⚡ ${swimSpeedMult}x` : "🏊 Berenang");
      return `${spd} ke Kerang #${t.i} (${d} m)`;
    }
    return "🐟 Mencari target berikutnya...";
  }

  function fishHuntTick(sc, now, nextShellTarget, shellDist) {
    const HUNT = divingHunt;
    if (!HUNT || !sc.tangkapan || !Array.isArray(sc.tangkapan.ekor)) {
      fishHunt.target = null;
      return false;
    }

    if (sc.mutiara != null) {
      fishHunt.sessionFoundPearl = true;
      fishHunt.antiRugiActive = false;
    }

    const fishes = extractFishList(sc);
    let hariIni = 0;
    for (let i = 0; i < fishes.length; i++) {
      if (fishes[i].sudah) hariIni++;
    }
    const tasCount = document.querySelectorAll('[data-testid="diving-tas-jual"]').length;
    const quota = { hariIni, perHari: HUNT.CFG.perHari, tasCount, tasMaks: HUNT.CFG.tasMaks };

    let antiRugiAffordableSet = null;
    if (fishHunt.antiRugi && typeof HUNT.evaluateAntiRugi === "function" && typeof HUNT.parseOxygenSeconds === "function") {
      const oxEl = document.querySelector('[data-testid="diving-oksigen"]');
      const remOx = HUNT.parseOxygenSeconds(oxEl?.textContent || "");
      const ar = HUNT.evaluateAntiRugi({
        enabled: fishHunt.antiRugi,
        hasPearlInSession: fishHunt.sessionFoundPearl,
        remainingOxygenSec: remOx,
        fishes,
        skippedSet: fishHunt.skipped,
        playerPos: { x: sc.p.x, y: sc.p.y, z: sc.p.z, d: Math.max(0, -sc.p.y - 0.35) },
        quota,
        swimSpeedMult
      });
      if (ar.trigger) {
        fishHunt.antiRugiActive = true;
        fishHunt.enabled = true;
        fishHunt.mode = "all";
        fishHunt.force = true;
        if (Array.isArray(ar.affordableIds)) {
          antiRugiAffordableSet = new Set(ar.affordableIds);
        }
      } else if (fishHunt.antiRugiActive && ar.reason !== "time_plenty") {
        fishHunt.antiRugiActive = false;
      }
    }

    if (!fishHunt.enabled) {
      fishHunt.target = null;
      return false;
    }
    if (sc.permukaan && !fishHunt.antiRugiActive) return false;

    if (hariIni >= HUNT.CFG.perHari || tasCount >= HUNT.CFG.tasMaks) {
      fishHunt.target = null;
      return false;
    }

    const activeFishList = antiRugiAffordableSet
      ? fishes.filter((f) => antiRugiAffordableSet.has(f.i))
      : fishes;

    let activeFish = null;
    if (fishHunt.target) {
      activeFish = fishes.find(f => f.i === fishHunt.target.i) || null;
      if (!activeFish || activeFish.sudah) {
        fishHunt.lastCatchAt = now;
        dlog("fish_caught", { i: fishHunt.target.i });
        fishHunt.target = null;
        activeFish = null;
      } else if (now - fishHunt.startedAt > HUNT.CFG.targetTimeoutMs) {
        fishHunt.skipped.add(activeFish.i);
        dlog("fish_timeout", { i: activeFish.i });
        fishHunt.target = null;
        activeFish = null;
      }
    }

    if (!activeFish) {
      const picked = HUNT.pickNextFish({
        mode: fishHunt.mode,
        fishes: activeFishList,
        skippedSet: fishHunt.skipped,
        playerPos: { x: sc.p.x, y: sc.p.y, z: sc.p.z, d: Math.max(0, -sc.p.y - 0.35) },
        nextShell: nextShellTarget && !nextShellTarget.fishOnly ? nextShellTarget : null,
        remainingShells: fishHunt.remainingShells,
        quota
      });
      if (!picked) return false;
      fishHunt.target = picked;
      fishHunt.startedAt = now;
      activeFish = picked;
      dlog("fish_target", { i: picked.i, jenis: picked.jenis, cara: picked.cara });
    } else {
      const curDist = Math.hypot(activeFish.x - sc.p.x, activeFish.y - sc.p.y, activeFish.z - sc.p.z);
      if (curDist > 8) {
        const better = HUNT.pickNextFish({
          mode: fishHunt.mode,
          fishes,
          skippedSet: fishHunt.skipped,
          playerPos: { x: sc.p.x, y: sc.p.y, z: sc.p.z, d: Math.max(0, -sc.p.y - 0.35) },
          nextShell: nextShellTarget && !nextShellTarget.fishOnly ? nextShellTarget : null,
          remainingShells: fishHunt.remainingShells,
          quota,
          currentTargetId: activeFish.i
        });
        if (better && better.i !== activeFish.i) {
          fishHunt.target = better;
          fishHunt.startedAt = now;
          activeFish = better;
          dlog("fish_switch_efficient", { i: better.i, jenis: better.jenis, cara: better.cara });
        }
      }
    }

    const dist3D = Math.hypot(activeFish.x - sc.p.x, activeFish.y - sc.p.y, activeFish.z - sc.p.z);
    if (!fishHunt.force && nextShellTarget && !nextShellTarget.fishOnly &&
        HUNT.shouldPrioritizeShellFirst({ distToShell: shellDist, distToFish: dist3D })) {
      fishHunt.target = null;
      return false;
    }
    const keadaan = typeof sc.keadaan === "function" ? sc.keadaan() : null;
    const btnTombak = document.querySelector('[data-testid="diving-tombak"]');
    const tombakEquipped = !!(btnTombak && btnTombak.getAttribute("aria-pressed") === "true");
    const btnTembak = document.querySelector('[data-testid="diving-tembak"]');
    const shootReady = !!(btnTembak && !btnTembak.disabled);
    const btnHand = document.querySelector('[data-testid="diving-tangkap-tangan"]');
    const handReady = !!(btnHand && !btnHand.disabled && btnHand.getAttribute("aria-busy") !== "true");
    const busy = !!(btnHand && btnHand.getAttribute("aria-busy") === "true");

    const act = HUNT.decideFishAction({
      cara: activeFish.cara,
      dist3D,
      tombakEquipped,
      tombakSiap: keadaan && keadaan.tangkap ? keadaan.tangkap.siap : 1,
      bidikanMatch: !!(keadaan && keadaan.tangkap && keadaan.tangkap.bidikan),
      tanganDekatMatch: !!(keadaan && keadaan.tangkap && keadaan.tangkap.dekat && keadaan.tangkap.dekat.i === activeFish.i),
      shootReady,
      handReady,
      busy,
      now,
      lastCatchAt: fishHunt.lastCatchAt
    });

    const nv = getNavigator();
    if (act.type === "swim") {
      if (teleportEnabled) {
        const offset = activeFish.cara === "tombak" ? 4.2 : 1.1;
        teleportTo(sc, activeFish.x - offset, activeFish.y, activeFish.z);
        if (nv) nv.hold(now);
        return true;
      }
      const fishNavTarget = {
        i: -1,
        x: activeFish.x,
        z: activeFish.z,
        d: Math.max(0.5, -activeFish.y - 0.35)
      };
      if (!nv) {
        const ddFish = fishNavTarget.d - Math.max(0, -sc.p.y - 0.35);
        applySwimMotion(sc, nv, {
          yaw: Math.atan2(activeFish.x - sc.p.x, activeFish.z - sc.p.z),
          gerak: { x: 0, y: 1 },
          tegak: ddFish > 0.8 ? -1 : (ddFish < -0.8 ? 1 : 0),
          mode: "none"
        }, now);
        return true;
      }
      const plannedFishTarget = resolvePlannedDiveWaypoint(sc, fishNavTarget, now);
      const out = nv.step({
        now,
        pos: { x: sc.p.x, y: sc.p.y, z: sc.p.z },
        target: plannedFishTarget,
        rocks: sc.dunia && sc.dunia.batuBesar,
        pitch: sc.pitch,
        surfaceY: sc.pen && typeof sc.pen.apung === "number" ? sc.pen.apung : undefined,
        floorFn: sc.dunia && typeof sc.dunia.tinggi === "function" ? (x, z) => sc.dunia.tinggi(x, z) : undefined
      });
      if (out.stop) {
        fishHunt.skipped.add(activeFish.i);
        fishHunt.target = null;
        return true;
      }
      applySwimMotion(sc, nv, out, now);
      return true;
    }

    if (nv) nv.hold(now);
    try {
      sc.setGerak(0, 0);
      sc.setTegak(0);
    } catch (e) {}

    if (activeFish.cara === "tombak") {
      if (typeof sc.bidikKe === "function") {
        sc.bidikKe(activeFish.i);
      } else if (sc.cam && sc.cam.position) {
        const ang = HUNT.computeAimAngles(sc.cam.position, activeFish);
        sc.yaw = turnAngleSmooth(sc.yaw, ang.yaw, 0.22);
        const curPitch = Number.isFinite(sc.pitch) ? sc.pitch : 0;
        const pDiff = ang.pitch - curPitch;
        sc.pitch = curPitch + Math.max(-0.15, Math.min(0.15, pDiff));
      }
      if (act.type === "equip_tombak" && btnTombak) {
        btnTombak.click();
      } else if (act.type === "shoot" && btnTembak) {
        fishHunt.lastCatchAt = now;
        btnTembak.click();
      }
    } else if (act.type === "catch_hand" && btnHand) {
      fishHunt.lastCatchAt = now;
      btnHand.click();
    }
    return true;
  }

  // ---- Log diagnostik ----
  // Buffer cincin 400 entri. Salin lewat tombol "Salin Log" di panel radar, atau
  // panggil window.__KS_DIVING_DUMP() di konsol. Snapshot dicatat saat berhenti, nyangkut,
  // tiba, klik buka, dan tiap 5 detik selama auto-pilot aktif.
  const DLOG = { buf: [], max: 400 };

  function r1(n) { return typeof n === "number" && isFinite(n) ? Math.round(n * 10) / 10 : n; }

  function dlog(type, data) {
    DLOG.buf.push(Object.assign({ t: Math.round(performance.now()), at: new Date().toISOString().slice(11, 23), type }, data || {}));
    if (DLOG.buf.length > DLOG.max) DLOG.buf.shift();
  }

  function snapshot(sc, target) {
    try {
      const p = sc.p;
      const OPEN = divingOpen;
      const item = target ? findShellItem(sc, target) : null;
      const rocks = sc.dunia && sc.dunia.batuBesar;
      let nearRocks = [];
      if (Array.isArray(rocks)) {
        nearRocks = rocks
          .filter(r => r && typeof r.x === "number")
          .map(r => ({ gap: Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z) - r.r, x: r.x, y: r.y, z: r.z, r: r.r }))
          .sort((a, b) => a.gap - b.gap)
          .slice(0, 2)
          .map(r => ({ gap: r1(r.gap), x: r1(r.x), y: r1(r.y), z: r1(r.z), r: r1(r.r) }));
      }
      const nv = navigator;
      return {
        pos: { x: r1(p.x), y: r1(p.y), z: r1(p.z) },
        yaw: r1(sc.yaw), pitch: r1(sc.pitch),
        speed: sc.v ? { h: r1(Math.hypot(sc.v.x, sc.v.z)), v: r1(sc.v.y) } : null,
        floor: sc.dunia && typeof sc.dunia.tinggi === "function" ? r1(sc.dunia.tinggi(p.x, p.z)) : null,
        flags: { kunci: !!sc.kunci, tertangkap: !!sc.tertangkap, permukaan: !!sc.permukaan, membuka: !!sc.membuka },
        page: { vis: document.visibilityState, focus: document.hasFocus() },
        target: target ? {
          i: target.i, x: r1(target.x), z: r1(target.z), d: r1(target.d),
          itemY: item ? r1(item.y) : null,
          dibuka: item ? !!item.dibuka : null,
          gameDist: OPEN && item ? r1(OPEN.gameDistance(p, target, item)) : null,
          kerangDekat: typeof sc.kerangDekat === "function" ? sc.kerangDekat() : null
        } : null,
        nav: nv ? {
          stuck: nv.state.stuckLevel, relax: nv.state.relax,
          best: r1(nv.state.bestDist), mode: lastAvoidMode
        } : null,
        phase: autopilot.phase,
        rocks: nearRocks
      };
    } catch (err) {
      return { err: String(err) };
    }
  }

  function dumpText() {
    const head = `KS Diving log | ${new Date().toISOString()} | ext ${extensionVersion} | ${location.href}\n`;
    return head + DLOG.buf.map(e => JSON.stringify(e)).join("\n");
  }

  window.__KS_DIVING_DUMP = dumpText;
  window.addEventListener("ks_diving_dump", () => {
    window.dispatchEvent(new CustomEvent("ks_diving_dump_result", { detail: { text: dumpText() } }));
  });

  document.addEventListener("visibilitychange", () => {
    dlog("visibility", { state: document.visibilityState, active: autopilot.active });
    console.log("[DivingAutopilot] Tab", document.visibilityState, autopilot.active ? "(auto-pilot aktif)" : "");
  });
  window.addEventListener("blur", () => dlog("blur", { active: autopilot.active }));
  window.addEventListener("focus", () => dlog("focus", { active: autopilot.active }));

  // Navigator anti-nyangkut (diving-avoid.ts): hindari batu, waypoint bila kerang
  // terkurung batu, pemulihan nyangkut, dan watchdog kemajuan. Dimuat terpisah,
  // jadi dibuat saat pertama dipakai.
  const divePathCache = { points: null, idx: 1, goalX: 0, goalZ: 0, computedAt: 0 };

  function resolvePlannedDiveWaypoint(sc, goal, now) {
    const ROUTE = divingRoute;
    const rocks = sc?.dunia?.batuBesar;
    if (!ROUTE || typeof ROUTE.planPath3D !== "function" || !Array.isArray(rocks) || rocks.length === 0) {
      return goal;
    }
    const ptsExisting = divePathCache.points;
    let offPath = false;
    if (Array.isArray(ptsExisting) && ptsExisting.length >= 2) {
      const wpCur = ptsExisting[Math.min(divePathCache.idx, ptsExisting.length - 1)];
      if (Math.hypot(wpCur.x - sc.p.x, wpCur.z - sc.p.z) > 16 && (now - divePathCache.computedAt > 2500)) {
        offPath = true;
      }
    }
    const goalChanged =
      !ptsExisting ||
      Math.hypot(goal.x - divePathCache.goalX, goal.z - divePathCache.goalZ) > 3.5 ||
      offPath;
    if (goalChanged) {
      const floorFn = sc.dunia && typeof sc.dunia.tinggi === "function" ? (x, z) => sc.dunia.tinggi(x, z) : null;
      const res = ROUTE.planPath3D({
        start: { x: sc.p.x, y: sc.p.y, z: sc.p.z },
        goal,
        rocks,
        floorFn
      });
      divePathCache.points = res.points;
      divePathCache.idx = 1;
      divePathCache.goalX = goal.x;
      divePathCache.goalZ = goal.z;
      divePathCache.computedAt = now;
    }
    const pts = divePathCache.points;
    if (!Array.isArray(pts) || pts.length < 2) return goal;
    while (divePathCache.idx < pts.length - 1) {
      const wp = pts[divePathCache.idx];
      const nextWp = pts[divePathCache.idx + 1];
      const distXZ = Math.hypot(wp.x - sc.p.x, wp.z - sc.p.z);
      const passedWaypoint =
        (nextWp.x - wp.x) * (sc.p.x - wp.x) + (nextWp.z - wp.z) * (sc.p.z - wp.z) > 0 &&
        distXZ < 8;
      if (distXZ < 3.5 || passedWaypoint) {
        divePathCache.idx++;
      } else {
        break;
      }
    }
    if (divePathCache.idx >= pts.length - 1) return goal;
    const wp = pts[divePathCache.idx];
    return { x: wp.x, y: wp.y, z: wp.z, d: Math.max(0.5, -wp.y) };
  }

  let navigator = null;
  let lastAvoidMode = "none";

  function getNavigator() {
    if (!navigator && divingAvoid) {
      navigator = divingAvoid.createNavigator();
    }
    return navigator;
  }

  // Perilaku ala manusia (diving-human.ts): goyang arah, jeda di jalan, jeda sebelum buka.
  let human = null;
  let motion = null;
  let humanizeEnabled = true;

  function getHuman() {
    if (!human && divingHuman) human = divingHuman.createHuman();
    return human;
  }

  window.addEventListener("ks_humanize_toggle", (e) => {
    humanizeEnabled = !!(e.detail && e.detail.enabled);
    if (!humanizeEnabled) motion = null;
  });

  function resetNav() {
    if (navigator) navigator.reset();
    motion = null;
    divePathCache.points = null;
    divePathCache.idx = 1;
  }

  function findShellItem(sc, target) {
    if (!Array.isArray(sc.kerang) || (target.hari && sc.opts?.hari && target.hari !== sc.opts.hari)) return null;
    const indexed = sc.kerang[target.i];
    const item = indexed?.k?.i === target.i ? indexed : sc.kerang.find(k => k?.k?.i === target.i);
    if (!item || Math.round(item.k.x * 10) !== Math.round(target.x * 10) ||
        Math.round(item.k.z * 10) !== Math.round(target.z * 10)) return null;
    return item;
  }

  // Jarak permukaan batu terdekat dari pemain (meter); Infinity bila tidak ada batu.
  function nearestRockGap(sc, px, py, pz) {
    const rocks = sc.dunia && sc.dunia.batuBesar;
    if (!Array.isArray(rocks)) return Infinity;
    let best = Infinity;
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      if (!r || typeof r.x !== "number") continue;
      const g = Math.hypot(px - r.x, py - r.y, pz - r.z) - r.r;
      if (g < best) best = g;
    }
    return best;
  }

  function turnAngleSmooth(cur, target, maxStep) {
    if (!Number.isFinite(cur)) return target;
    let diff = target - cur;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff <= -Math.PI) diff += 2 * Math.PI;
    return cur + Math.max(-maxStep, Math.min(maxStep, diff));
  }

  function applySwimMotion(sc, nv, command, now, { humanize = false, nearTarget = false } = {}) {
    if (!motion) motion = getHuman()?.createMotion();
    const calm = (command.mode === "none" || command.mode === "direct") &&
      (!nv || (nv.state.stuckLevel === 0 && now >= nv.state.recoverUntil)) &&
      nearestRockGap(sc, sc.p.x, sc.p.y, sc.p.z) > 8;
    const turn = motion?.step({
      now, desiredYaw: command.yaw, currentYaw: sc.yaw,
      calm, canPause: calm, nearTarget, humanize
    });
    if (turn?.startPause) {
      nv?.hold(now);
      sc.setGerak(0, 0);
      sc.setTegak(0);
      return;
    }

    // Saat belok lebar (termasuk saat avoid/dekat batu), belok tetap halus per tick agar tidak langsung snap.
    const rawYaw = turn?.yaw ?? command.yaw;
    if (calm) {
      sc.yaw = rawYaw;
    } else {
      const maxStep = (command.mode === "recover" || command.mode === "blocked") ? 0.30 : 0.22;
      sc.yaw = turnAngleSmooth(sc.yaw, rawYaw, maxStep);
    }
    const forward = Math.max(0, Math.cos(command.yaw - sc.yaw));
    if (forward < 0.5) nv?.hold(now);
    sc.setGerak(command.gerak.x, command.gerak.y * forward);
    sc.setTegak(command.tegak);
  }

  function reportAvoid(mode) {
    if (lastAvoidMode === mode) return;
    dlog("mode", { from: lastAvoidMode, to: mode });
    lastAvoidMode = mode;
    window.dispatchEvent(new CustomEvent("ks_autopilot_avoid", { detail: { mode } }));
  }

  // Kabur dari hiu (diving-shark.ts). Hiu memburu hanya di kedalaman > 6 m, jadi jalan aman
  // satu-satunya adalah naik. Navigator kedua dipakai hanya untuk menghindari batu saat kabur,
  // supaya status nyangkut/kemajuan navigator utama tidak terganggu.
  let shark = null;
  let fleeNav = null;
  let lastSharkMode = "clear";

  function getShark() {
    if (!shark && divingShark) shark = divingShark.createShark();
    return shark;
  }

  function getFleeNav() {
    if (!fleeNav && divingAvoid) fleeNav = divingAvoid.createNavigator();
    return fleeNav;
  }

  function reportShark(mode, res) {
    if (lastSharkMode === mode) return;
    lastSharkMode = mode;
    window.dispatchEvent(new CustomEvent("ks_autopilot_shark", {
      detail: { mode, dist: res && res.dist, depth: res && res.depth }
    }));
  }

  // Baca hiu dari scene game (hiuS, sama dengan yang dipakai game) dan indikator merah di HUD game.
  function readShark(sc) {
    let hiu = null;
    const h = sc.hiuS;
    if (h && h.aktif && h.pergi <= 0 && h.p && typeof h.p.x === "number") {
      hiu = {
        p: { x: h.p.x, y: h.p.y, z: h.p.z },
        awas: !!h.awas, memburu: !!h.memburu, sergap: h.sergap > 0
      };
    } else if (!h && typeof sc.keadaan === "function") {
      // Cadangan bila hiuS tidak ada: keadaan().hiu hanya punya jarak dan sudut relatif kamera.
      try {
        const k = sc.keadaan();
        if (k && k.hiu && typeof k.hiu.jarak === "number") {
          const a = (typeof sc.yaw === "number" ? sc.yaw : 0) + (k.hiu.sudut || 0);
          hiu = {
            p: { x: sc.p.x + Math.sin(a) * k.hiu.jarak, y: sc.p.y, z: sc.p.z + Math.cos(a) * k.hiu.jarak },
            awas: !!k.hiu.awas, memburu: !!k.hiu.memburu, sergap: false
          };
        }
      } catch (e) {}
    }
    let domDanger = false;
    try {
      const el = document.querySelector('[data-testid="diving-hiu"][data-bahaya]');
      domDanger = !!el && !el.hasAttribute("data-aman");
    } catch (e) {}
    return { hiu, domDanger };
  }

  // Satu tick kabur/sembunyi. Hasil true bila tick ini sudah diurus (auto-pilot tidak lanjut).
  function sharkTick(sc, now) {
    const sh = getShark();
    if (!sh) return false;
    const { hiu, domDanger } = readShark(sc);
    const res = sh.assess({ now, pos: { x: sc.p.x, y: sc.p.y, z: sc.p.z }, hiu, domDanger });

    if (res.event) {
      const snapS = snapshot(sc, autopilot.target);
      dlog("shark", { event: res.event, mode: res.mode, dist: r1(res.dist), depth: r1(res.depth), domDanger, hiu: hiu ? { memburu: hiu.memburu, awas: hiu.awas, x: r1(hiu.p.x), y: r1(hiu.p.y), z: r1(hiu.p.z) } : null, snap: snapS });
      console.warn("[DivingAutopilot] Hiu:", res.event, "mode", res.mode, "jarak", r1(res.dist), "kedalaman", r1(res.depth));
      if (res.event === "flee_start") {
        const fn = getFleeNav();
        if (fn) fn.reset();
        // Jangan berhenti membuka kerang di tengah ancaman: batalkan, dekati lagi setelah aman.
        if (autopilot.phase === "open") {
          dlog("open_abort_shark", { target: autopilot.target && autopilot.target.i });
          autopilot.phase = "swim";
          autopilot.opener = null;
        }
      }
    }
    reportShark(res.mode, res);
    if (res.mode === "clear") return false;

    // Jika ada hiu: coba alihkan ke kerang lain terdekat yang aman dari hiu
    // (saat sudah di kedalaman aman "hide" atau teleport aktif), daripada menunggu hiu pergi.
    const SHARK_MOD = divingShark;
    if (autopilot.active && hiu && hiu.p && (res.mode === "hide" || teleportEnabled) &&
        SHARK_MOD && typeof SHARK_MOD.pickSafeDetourShell === "function") {
      const detour = SHARK_MOD.pickSafeDetourShell({
        playerPos: sc.p,
        hiu,
        currentTarget: autopilot.target,
        remainingShells: fishHunt.remainingShells
      });
      if (detour) {
        dlog("shark_detour", { from: autopilot.target && autopilot.target.i, to: detour.i, mode: res.mode });
        console.log("[DivingAutopilot] Ada hiu! Alihkan ke kerang aman terdekat #", detour.i);
        autopilot.target = { ...detour, hari: sc.opts?.hari ?? autopilot.target?.hari };
        autopilot.phase = "swim";
        autopilot.opener = null;
        resetNav();
        sh.reset();
        reportShark("clear");
        window.dispatchEvent(new CustomEvent("ks_autopilot_status", {
          detail: { active: true, target: autopilot.target }
        }));
        return false;
      }
    }

    const nv = getNavigator();
    if (nv) nv.hold(now); // diam atau menyimpang karena hiu bukan nyangkut
    const cmd = sh.steer(res);

    if (res.mode === "flee") {
      let yaw = res.awayYaw !== null ? res.awayYaw : sc.yaw;
      let gx = 0;
      let gy = res.awayYaw !== null ? 1 : 0;
      const fn = res.awayYaw !== null ? getFleeNav() : null;
      if (fn) {
        // Titik tujuan 25 m ke arah menjauh dan dangkal; navigator hanya mengatur belokan menghindari batu.
        const p = sc.p;
        const out = fn.step({
          now,
          pos: { x: p.x, y: p.y, z: p.z },
          target: { i: -1, x: p.x + Math.sin(yaw) * 25, z: p.z + Math.cos(yaw) * 25, d: 3 },
          rocks: sc.dunia && sc.dunia.batuBesar,
          pitch: sc.pitch,
          surfaceY: sc.pen && typeof sc.pen.apung === "number" ? sc.pen.apung : undefined,
          floorFn: sc.dunia && typeof sc.dunia.tinggi === "function" ? (x, z) => sc.dunia.tinggi(x, z) : undefined
        });
        if (!out.stop) {
          yaw = out.yaw;
          gx = out.gerak.x;
          gy = out.gerak.y;
        }
      }
      if (typeof yaw === "number") sc.yaw = yaw;
      sc.setGerak(gx, gy);
      sc.setTegak(cmd ? cmd.tegak : 1);
    } else {
      // Bersembunyi di zona aman: diam, jaga kedalaman 3-5 m.
      sc.setGerak(0, 0);
      sc.setTegak(cmd ? cmd.tegak : 0);
    }
    return true;
  }

  window.addEventListener("ks_autopilot_command", (e) => {
    const cmd = e.detail;
    if (cmd.fishHunt && typeof cmd.fishHunt === "object") {
      fishHunt.enabled = !!cmd.fishHunt.enabled;
      fishHunt.mode = cmd.fishHunt.mode === "all" ? "all" : "near_route";
      if (typeof cmd.fishHunt.force === "boolean") fishHunt.force = cmd.fishHunt.force;
      if (typeof cmd.fishHunt.antiRugi === "boolean") {
        fishHunt.antiRugi = cmd.fishHunt.antiRugi;
        if (!cmd.fishHunt.antiRugi) fishHunt.antiRugiActive = false;
      }
      if (Array.isArray(cmd.fishHunt.remainingShells)) {
        fishHunt.remainingShells = cmd.fishHunt.remainingShells;
      }
    }
    if (typeof cmd.swimSpeed === "number" && VALID_SWIM_SPEEDS.has(cmd.swimSpeed)) {
      swimSpeedMult = cmd.swimSpeed;
    }
    if (typeof cmd.teleport === "boolean") {
      teleportEnabled = cmd.teleport;
    }
    if (cmd.action === "start") {
      if (typeof cmd.humanize === "boolean") {
        humanizeEnabled = cmd.humanize;
        if (!humanizeEnabled) motion = null;
      }
      autopilot.active = true;
      autopilot.target = cmd.target;
      autopilot.autoOpen = cmd.autoOpen !== false;
      autopilot.autoChain = cmd.autoChain !== false;
      autopilot.phase = "swim";
      autopilot.opener = null;
      autopilot.lockedSince = 0;
      autopilot.lastSnapAt = 0;
      resetNav();
      autopilot.guardUntil = 0;
      console.log("[DivingAutopilot] Start towards kerang #", cmd.target.i);
      const sc0 = window.__KS_SCENE_INSTANCE;
      dlog("start", { target: cmd.target.i, autoOpen: autopilot.autoOpen, autoChain: autopilot.autoChain, snap: sc0 && sc0.p ? snapshot(sc0, cmd.target) : null });
      window.dispatchEvent(new CustomEvent("ks_autopilot_status", {
        detail: { active: true, target: cmd.target }
      }));
    } else if (cmd.action === "stop") {
      stopAutopilot("manual_stop");
    } else if (cmd.action === "skip" && !autopilot.target?.fishOnly) {
      stopAutopilot("manual_skip");
    }
  });

  function stopAutopilot(reason = "stopped", extra) {
    if (!autopilot.active) return;
    autopilot.active = false;
    const lastTarget = autopilot.target;
    autopilot.target = null;
    autopilot.phase = "swim";
    autopilot.opener = null;
    const guardDuringChain = autopilot.autoChain &&
      !["manual_stop", "user_input", "locked", "layout_changed"].includes(reason);
    autopilot.guardUntil = guardDuringChain ? performance.now() + 15000 : 0;
    if (!guardDuringChain && shark) shark.reset();

    const sc = window.__KS_SCENE_INSTANCE;
    const snap = sc && sc.p ? snapshot(sc, lastTarget) : null;
    if (sc) {
      try {
        sc.setGerak(0, 0);
        sc.setTegak(0);
      } catch (e) {}
    }

    reportAvoid("none");
    reportShark("clear");
    dlog("stop", { reason, extra, snap });
    if (reason === "arrived") {
      console.log("[DivingAutopilot] Stopped:", reason);
    } else {
      // Alasan selain tiba selalu disertai snapshot supaya sebabnya bisa dibaca dari konsol.
      console.warn("[DivingAutopilot] Stopped:", reason, extra || "", snap ? JSON.stringify(snap) : "");
    }
    window.dispatchEvent(new CustomEvent("ks_autopilot_status", {
      detail: { active: false, reason, target: lastTarget, autoChain: autopilot.autoChain }
    }));
  }

  // Keyboard cancel. Pintasan dengan Cmd/Ctrl/Alt (mis. Cmd+Opt+Panah untuk pindah tab)
  // bukan kemudi manual, jadi tidak membatalkan auto-pilot. Event buatan skrip
  // (isTrusted=false) juga diabaikan: hanya tombol fisik yang membatalkan.
  window.addEventListener("keydown", (e) => {
    if (!autopilot.active) return;
    if (e.metaKey || e.ctrlKey || e.altKey || !e.isTrusted) return;
    if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      stopAutopilot("user_input", e.code);
    }
  });

  // Mancing Boat Steer Hook (Direct Three.js Scene Input)
  window.addEventListener("ks_mancing_steer", (e) => {
    const sc = window.__KS_SCENE_INSTANCE;
    if (!sc) return;
    const { gas, belok } = e.detail || {};
    try {
      if (typeof sc.setInput === "function") {
        sc.setInput({ gas: typeof gas === "number" ? gas : 0, belok: typeof belok === "number" ? belok : 0 });
      }
    } catch (err) {}
  });

  // Fase buka kerang. Pemain diam sampai game sendiri menandai kerang terbuka (dibuka=true),
  // klik tombol hanya bila tombol game benar-benar ada, dan kegagalan (server menolak,
  // klik diabaikan, menjauh) dicoba ulang dengan jeda. Hasil dilaporkan jujur:
  // sukses -> ks_shell_opened_auto; gagal -> stopAutopilot("open_failed"|"unreachable").
  function beginOpen(sc, target, now) {
    const OPEN = divingOpen;
    autopilot.phase = "open";
    if (!autopilot.opener) {
      autopilot.opener = humanizeEnabled
        ? OPEN.createOpener()
        : OPEN.createOpener({ cfg: { settle: [0, 0] } });
      let minReadyAt = 0;
      if (autopilot.lastShellOpenedAt > 0 && autopilot.lastShellPos && target) {
        const lp = autopilot.lastShellPos;
        const distPrev = Math.hypot((target.x || 0) - lp.x, (target.z || 0) - lp.z, (target.d || 0) - lp.d);
        const minTravelMs = Math.max(6000, Math.round((distPrev / 3.0) * 1000));
        minReadyAt = autopilot.lastShellOpenedAt + minTravelMs;
      }
      autopilot.opener.begin(now, target.i, minReadyAt);
      console.log("[DivingAutopilot] Arrived at kerang #", target.i, "- opening...");
      dlog("arrive", { target: target.i, waitMs: Math.max(0, Math.round(minReadyAt - now)), snap: snapshot(sc, target) });
    } else {
      autopilot.opener.resume(now);
      dlog("arrive_again", { target: target.i });
    }
    try {
      sc.setGerak(0, 0);
      sc.setTegak(0);
    } catch (e) {}
  }

  function openTick(sc, target, item, gd, now, gameSelectedTarget) {
    const OPEN = divingOpen;
    const nv = getNavigator();
    if (nv) nv.hold(now);
    try {
      sc.setGerak(0, 0);
      sc.setTegak(0);
    } catch (e) {}

    const btn = document.querySelector('[data-testid="diving-kerang"]');
    const busy = !!(btn && btn.getAttribute("aria-busy") === "true");
    const act = autopilot.opener.tick(now, {
      dist: gd,
      busy,
      opened: !!(item && item.dibuka),
      targetInRange: gameSelectedTarget && gd < OPEN.CFG.jangkau,
      buttonReady: !!(btn && !btn.disabled && !busy &&
        (gameSelectedTarget || typeof sc.kerangDekat !== "function"))
    });

    if (act.type === "wait") return;

    if (act.type === "click") {
      dlog("click", { target: target.i, attempt: act.attempt, snap: snapshot(sc, target) });
      console.log("[DivingAutopilot] Klik buka kerang #", target.i, "percobaan", act.attempt);
      btn.click();
      return;
    }

    if (act.type === "reapproach") {
      autopilot.phase = "swim";
      dlog("reapproach", { target: target.i, reason: act.reason, snap: snapshot(sc, target) });
      console.warn("[DivingAutopilot] Dekati kerang lagi:", act.reason);
      return;
    }

    if (act.type === "success") {
      const reached = autopilot.target;
      const chain = autopilot.autoChain;
      autopilot.lastShellOpenedAt = now;
      if (reached) {
        autopilot.lastShellPos = { x: reached.x || 0, z: reached.z || 0, d: reached.d || 0 };
      }
      dlog("opened", { target: target.i, attempts: act.attempts });
      stopAutopilot("arrived");
      window.dispatchEvent(new CustomEvent("ks_shell_opened_auto", {
        detail: { kerang: reached, autoChain: chain, ok: true }
      }));
      return;
    }

    if (act.type === "fail") {
      stopAutopilot(act.reason, act.detail);
    }
  }

  // Loop Navigasi Auto-Pilot (50ms)
  setInterval(() => {
    // Jeda antar kerang (rantai): auto-pilot belum aktif lagi, tapi hiu tetap harus dihindari.
    if (!autopilot.active && autopilot.guardUntil > 0) {
      const sg = window.__KS_SCENE_INSTANCE;
      const nowG = performance.now();
      if (nowG > autopilot.guardUntil) {
        autopilot.guardUntil = 0;
        if (shark) shark.reset();
        reportShark("clear");
      } else if (sg && sg.p && !document.hidden && !sg.kunci && !sg.tertangkap) {
        try { sharkTick(sg, nowG); } catch (e) { console.warn("[DivingAutopilot] Error di penjaga hiu:", e); }
      }
      return;
    }
    if (!autopilot.active || !autopilot.target || !window.__KS_SCENE_INSTANCE) return;

    try {
      const sc = window.__KS_SCENE_INSTANCE;
      if (!sc.p) return;

      const now = performance.now();
      const OPEN = divingOpen;
      const target0 = autopilot.target;
      const item = target0.fishOnly ? null : findShellItem(sc, target0);
      if (!target0.fishOnly && Array.isArray(sc.kerang) && sc.kerang.length && !item) {
        stopAutopilot("layout_changed");
        return;
      }
      // Target navigator disetel agar jarak 3D-nya sama dengan jarak game (kerang.y + 0.3).
      // Tanpa ini "tiba" kita bisa meleset sampai 0.65 m dari jangkauan tombol buka (3.2 m).
      const target = OPEN && item ? OPEN.toNavTarget(target0, item) : target0;

      const px = sc.p.x;
      const pz = sc.p.z;
      const py = sc.p.y;
      const pd = Math.max(0, -py - 0.35);

      const dx = target.x - px;
      const dz = target.z - pz;
      const dd = target.d - pd;
      const distXZ = Math.hypot(dx, dz);
      const dist3D = Math.hypot(distXZ, dd);
      const gd = OPEN && item ? OPEN.gameDistance(sc.p, target0, item) : dist3D;

      // Log berkala (hanya ke buffer) untuk membaca perjalanan setelah kejadian.
      if (now - autopilot.lastSnapAt > 5000) {
        autopilot.lastSnapAt = now;
        dlog("tick", { snap: snapshot(sc, target0) });
      }

      const nvEarly = getNavigator();

      // Kerang sudah terbuka di game (mis. dibuka manual): selesai tanpa mengklik lagi.
      if (item && item.dibuka && autopilot.phase === "swim") {
        const reached = autopilot.target;
        const chain = autopilot.autoChain;
        dlog("already_open", { target: reached.i });
        stopAutopilot("arrived");
        window.dispatchEvent(new CustomEvent("ks_shell_opened_auto", {
          detail: { kerang: reached, autoChain: chain, ok: true }
        }));
        return;
      }

      // Input dikunci game (tertangkap hiu, sesi selesai): karakter memang tidak bergerak,
      // bukan nyangkut. Tahan pengukuran; berhenti hanya bila terkunci lama.
      if (sc.kunci || sc.tertangkap) {
        if (nvEarly) nvEarly.hold(now);
          if (!autopilot.lockedSince) {
          autopilot.lockedSince = now;
          dlog("locked", { kunci: !!sc.kunci, tertangkap: !!sc.tertangkap });
          console.warn("[DivingAutopilot] Game mengunci kontrol", sc.kunci ? "(kunci)" : "(tertangkap)");
        } else if (now - autopilot.lockedSince > 20000) {
          stopAutopilot("locked", sc.tertangkap ? "tertangkap" : "kunci");
        }
        return;
      }
      if (autopilot.lockedSince) {
        dlog("unlocked", { after: Math.round(now - autopilot.lockedSince) });
        autopilot.lockedSince = 0;
      }

      // Tab tersembunyi: game berhenti menggambar dan menggerakkan karakter. Posisi diam
      // saat itu bukan nyangkut, jadi pengukuran ditahan dan dilanjut saat tab kembali.
      if (document.hidden) {
        if (nvEarly) nvEarly.hold(now);
          return;
      }

      // Hiu: prioritas di atas semua (navigasi, buka kerang). Naik dan menjauh sampai aman.
      if (sharkTick(sc, now) || autopilot.target !== target0) {
          return;
      }

      // Mode Paksa Buru: abaikan kerang, langsung buru ikan sesuai aturan mode yang dipilih
      if (fishHunt.enabled && fishHunt.force) {
          if (fishHuntTick(sc, now, null, Infinity)) return;
        stopAutopilot("arrived");
        return;
      }

      const gameSelectedTarget = !!item && sc.kerangDekat?.() === target0.i;
      if (autopilot.phase === "open" && autopilot.opener) {
          openTick(sc, target0, item, gd, now, gameSelectedTarget);
        return;
      }

      // Berburu ikan sekalian (mode "near_route" atau "all") saat berenang
      if (fishHuntTick(sc, now, target0, gd)) {
          return;
      }
      if (target0 && target0.fishOnly) {
        stopAutopilot("arrived");
        return;
      }

      // Game bisa memilih target yang hanya terjangkau dari tepi batu.
      const arriveDist = OPEN ? OPEN.CFG.arriveDist : 2.8;
      const openRange = OPEN ? OPEN.CFG.jangkau : 3.2;
      if (gd <= arriveDist || (gameSelectedTarget && gd < openRange)) {
          if (autopilot.autoOpen && OPEN) {
          beginOpen(sc, target0, now);
        } else {
          stopAutopilot("arrived");
        }
        return;
      }

      if (item && isOpeningRangeInsideRock(sc, target0.x, item.y + 0.3, target0.z, openRange)) {
        stopAutopilot("no_progress", "inside_rock");
        return;
      }

      const nv = getNavigator();

      // Jeda "manusia" di jalan: diam sebentar sambil menoleh. Navigator diberi tahu supaya
      // diam ini tidak dihitung nyangkut atau tanpa kemajuan.
      if (nv && humanizeEnabled && motion && motion.paused(performance.now())) {
        const nowH = performance.now();
        nv.hold(nowH);
          const lookYaw = motion.hold(nowH);
        sc.yaw = lookYaw;
        sc.hadap = lookYaw;
        sc.setGerak(0, 0);
        sc.setTegak(0);
        reportAvoid("none");
        return;
      }

      if (teleportEnabled) {
        const destY = item ? item.y + 0.8 : -Math.max(1, target0.d || 1);
        teleportTo(sc, target0.x, destY, target0.z);
        if (nv) nv.hold(now);
        return;
      }
      if (!nv) {
        applySwimMotion(sc, nv, {
          yaw: Math.atan2(dx, dz),
          gerak: { x: 0, y: 1 },
          tegak: dd > 1.0 ? -1 : (dd < -1.0 ? 1 : 0),
          mode: "none"
        }, now);
        return;
      }

      // Navigator: hindari batu, waypoint A* bila rute terhalang batu, pulihkan bila nyangkut.
      const plannedShellTarget = resolvePlannedDiveWaypoint(sc, target, now);
      const out = nv.step({
        now: performance.now(),
        pos: { x: px, y: py, z: pz },
        target: plannedShellTarget,
        rocks: sc.dunia && sc.dunia.batuBesar,
        pitch: sc.pitch,
        surfaceY: sc.pen && typeof sc.pen.apung === "number" ? sc.pen.apung : undefined,
        floorFn: sc.dunia && typeof sc.dunia.tinggi === "function" ? (x, z) => sc.dunia.tinggi(x, z) : undefined
      });

      if (out.stop) {
        // stopAutopilot mencatat alasan beserta snapshot ke konsol dan buffer log.
        stopAutopilot(out.stop, "relax=" + out.relax);
        return;
      }
      if (out.mode === "recover" && lastAvoidMode !== "recover") {
        const snapS = snapshot(sc, target0);
        dlog("stuck", { level: nv.state.stuckLevel, snap: snapS });
        console.warn("[DivingAutopilot] Stuck level", nv.state.stuckLevel, "- recovering", JSON.stringify(snapS));
      }

      reportAvoid(out.mode);

      applySwimMotion(sc, nv, out, now, { humanize: humanizeEnabled, nearTarget: dist3D < 6 });

      // Highlight mesh kerang target agar selalu kelihatan dan berkilau di Three.js!
      if (item) {
        if (item.m && item.m.g) {
          item.m.g.visible = true; // Jangan di-cull oleh jarak
        }
        if (item.kilap) {
          item.kilap.visible = true;
        }
      }
    } catch (e) {
      console.warn("[DivingAutopilot] Error in tick:", e);
    }
  }, 50);

  // 5. Fitur Auto-Pilot Ojol Mode Kendarai (Pendekatan seperti Diving Autopilot)
  let ojolAutopilot = {
    active: false,
    lastX: null,
    lastY: null,
    stuckTicks: 0
  };

  window.addEventListener("ks_ojol_autopilot_command", (e) => {
    const cmd = e.detail || {};
    if (cmd.action === "start") {
      ojolAutopilot.active = true;
      ojolAutopilot.stuckTicks = 0;
      ojolAutopilot.lastX = null;
      ojolAutopilot.lastY = null;
      console.log("[AutoOjol] Autopilot started!");
      window.dispatchEvent(new CustomEvent("ks_ojol_autopilot_status", {
        detail: { active: true }
      }));
    } else if (cmd.action === "stop") {
      stopOjolAutopilot("manual_stop");
    }
  });

  function stopOjolAutopilot(reason = "stopped") {
    if (!ojolAutopilot.active) return;
    ojolAutopilot.active = false;
    const inst = window.__KS_VILLAGE_INSTANCE;
    if (inst) {
      try {
        if (inst.keys) inst.keys.delete("w");
        if (inst.walk && inst.walk.w) inst.walk.w.speed = 0;
        if (typeof inst.setKemudi === "function") inst.setKemudi("berhenti");
      } catch (e) {}
    }
    console.log("[AutoOjol] Autopilot stopped:", reason);
    window.dispatchEvent(new CustomEvent("ks_ojol_autopilot_status", {
      detail: { active: false, reason }
    }));
  }

  // Loop Navigasi Auto-Pilot Ojol (50ms, mengemudi WASD murni mengikuti rute jalan)
  setInterval(() => {
    if (!ojolAutopilot.active) return;

    try {
      const inst = window.__KS_VILLAGE_INSTANCE;
      if (!inst || !inst.walk || !inst.walk.w) return;

      // Matikan kemudi tile bawaan game agar tidak konflik / muter-muter
      if (inst.kemudiPakai) {
        if (typeof inst.setKemudiMode === "function") {
          try { inst.setKemudiMode(false); } catch (e) {}
        }
        inst.kemudiPakai = false;
      }
      if (inst.kemudi) inst.kemudi = null;

      const w = inst.walk.w;
      const nav = inst.nav || inst.kemudiTujuan?.nav;

      if (nav && nav.route && Array.isArray(nav.route.pts) && nav.route.pts.length > 0 && nav.route.to) {
        const pts = nav.route.pts;
        const to = nav.route.to;
        const curX = w.x;
        const curY = w.y;
        const distToFinal = Math.hypot(to.x - curX, to.y - curY);

        // Jika sampai di tujuan (< 1.4 petak - threshold resmi game t2.Y)
        if (distToFinal <= 1.4) {
          if (inst.keys) inst.keys.delete("w");
          w.speed = 0;
          window.dispatchEvent(new CustomEvent("ks_ojol_nav_tick", {
            detail: { curX, curY, distToFinal, to, arrived: true, hasRoute: true }
          }));
          return;
        }

        // 1. Cari segmen jalan terdekat di rute
        let activeSeg = 0;
        let minOff = 1e9;
        for (let i = 0; i < pts.length - 1; i++) {
          const pA = pts[i];
          const pB = pts[i + 1];
          const ux = pB.x - pA.x;
          const uy = pB.y - pA.y;
          const lenSq = ux * ux + uy * uy;
          const t = lenSq ? Math.max(0, Math.min(1, ((curX - pA.x) * ux + (curY - pA.y) * uy) / lenSq)) : 0;
          const off = Math.hypot(curX - (pA.x + ux * t), curY - (pA.y + uy * t));
          if (off < minOff - 1e-4) {
            minOff = off;
            activeSeg = i;
          }
        }

        // 2. Ikuti per checkpoint secara sekuensial (dilarang loncat/potong diagonal)
        let targetSeg = activeSeg;
        let pA = pts[targetSeg];
        let pB = pts[targetSeg + 1];
        let distToB = Math.hypot(pB.x - curX, pB.y - curY);

        // Jika sudah tiba di checkpoint tikungan (radius <= 0.5) dan masih ada checkpoint berikutnya
        if (distToB <= 0.5 && targetSeg + 1 < pts.length - 1) {
          targetSeg += 1;
          pA = pts[targetSeg];
          pB = pts[targetSeg + 1];
          distToB = Math.hypot(pB.x - curX, pB.y - curY);
        }

        // 3. Jaga posisi tetap di tengah aspal jalan (tidak menabrak rumah)
        const isVertical = Math.abs(pB.x - pA.x) < 0.1;
        const isHorizontal = Math.abs(pB.y - pA.y) < 0.1;
        let aimX = pB.x;
        let aimY = pB.y;

        if (isVertical) {
          if (Math.abs(curX - pB.x) > 0.25) {
            w.x = pB.x + Math.sign(curX - pB.x) * 0.25;
          }
        } else if (isHorizontal) {
          if (Math.abs(curY - pB.y) > 0.25) {
            w.y = pB.y + Math.sign(curY - pB.y) * 0.25;
          }
        }

        // 4. Hitung sudut kemudi dan belok halus ke arah checkpoint jalan berikutnya
        const dx = aimX - curX;
        const dy = aimY - curY;
        const targetBearing = Math.atan2(dx, dy);

        let diff = Math.atan2(Math.sin(targetBearing - w.heading), Math.cos(targetBearing - w.heading));
        const maxTurn = 0.35; // Putaran halus ~7 rad/detik
        if (Math.abs(diff) <= maxTurn) {
          w.heading = targetBearing;
        } else {
          w.heading += Math.sign(diff) * maxTurn;
        }

        if (inst.walk.obj) {
          inst.walk.obj.rotation.y = w.heading;
        }

        // Tahan tombol W untuk melaju di jalur jalan
        if (inst.keys) {
          inst.keys.add("w");
        }

        // 5. Deteksi & Penanganan Anti-Macet (Hanya dorong searah sumbu jalan)
        if (ojolAutopilot.lastX !== null && ojolAutopilot.lastY !== null) {
          const moved = Math.hypot(curX - ojolAutopilot.lastX, curY - ojolAutopilot.lastY);
          if (moved < 0.08) {
            ojolAutopilot.stuckTicks++;
            if (ojolAutopilot.stuckTicks >= 6) { // ~300ms tanpa pergerakan
              if (isVertical) {
                w.x = pB.x;
                w.y += Math.sign(dy || 1) * 0.35;
              } else if (isHorizontal) {
                w.y = pB.y;
                w.x += Math.sign(dx || 1) * 0.35;
              } else {
                const len = Math.hypot(dx, dy) || 1;
                w.x += (dx / len) * 0.35;
                w.y += (dy / len) * 0.35;
              }
              ojolAutopilot.stuckTicks = 0;
            }
          } else {
            ojolAutopilot.stuckTicks = 0;
          }
        }
        ojolAutopilot.lastX = curX;
        ojolAutopilot.lastY = curY;

        window.dispatchEvent(new CustomEvent("ks_ojol_nav_tick", {
          detail: {
            curX,
            curY,
            distToFinal,
            to,
            targetCheckpoint: pB,
            seg: targetSeg,
            totalSegments: pts.length - 1,
            arrived: false,
            hasRoute: true
          }
        }));
      } else {
        // Rute belum aktif atau sudah selesai
        if (inst.keys) inst.keys.delete("w");
        window.dispatchEvent(new CustomEvent("ks_ojol_nav_tick", {
          detail: { curX: w.x, curY: w.y, distToFinal: 0, hasRoute: false }
        }));
      }
    } catch (err) {
      console.warn("[AutoOjol] Error in navigation tick:", err);
    }
  }, 50);
}
