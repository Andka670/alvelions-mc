/*
 * ALVELIONS MC - NetherNet status checker.
 * Primary: iceFetch /api/info (GET /v1/join through a proxy).
 * Fallback: mc-api Bedrock endpoint (supports modern NetherNet servers).
 * A server is only shown as ONLINE after a provider returns valid server metadata.
 */
(function () {
    "use strict";

    const SERVER_HOST = "alvelionssmp.my.id";
    const SERVER_PORT = 26714;
    const API_BASE = "https://icefetch.tools.kt04.com/api/info";
    const FALLBACK_BASE = "https://mc-api.bisai.dev/v1/server/bedrock/";
    // Let iceFetch detect HTTP vs HTTPS; forcing one mode can break after host changes.
    const API_URL = API_BASE + "?" + new URLSearchParams({
        host: SERVER_HOST,
        port: String(SERVER_PORT)
    }).toString();
    const FALLBACK_URL = FALLBACK_BASE + encodeURIComponent(`${SERVER_HOST}:${SERVER_PORT}`);

    // Keep requests infrequent. Both providers cache server results upstream.
    const CACHE_TTL_MS = 60 * 1000;
    const CACHE_STALE_MS = 10 * 60 * 1000;
    const REQUEST_TIMEOUT_MS = 8000;
    const STORAGE_KEY = "alvelions_nethernet_status_v2";

    let cachedObservation = null;
    let inFlightRequest = null;
    let lastError = "";

    function readStoredCache() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || !parsed.data || !Number.isFinite(parsed.savedAt)) return null;
            if (Date.now() - parsed.savedAt > CACHE_STALE_MS) return null;
            return parsed;
        } catch (_) {
            return null;
        }
    }

    function writeStoredCache(data) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), data }));
        } catch (_) {
            // Storage is optional; a failed write must not break a live status check.
        }
    }

    function describeApiError(body, httpStatus, provider) {
        const raw = body && (body.error?.message || body.error || body.message || body.detail);
        const detail = typeof raw === "string" ? raw : raw ? JSON.stringify(raw) : "";
        if (httpStatus === 429) return `${provider}: batas permintaan tercapai (HTTP 429).`;
        if (httpStatus === 404) return `${provider}: endpoint tidak ditemukan (HTTP 404).`;
        if (httpStatus >= 500) return `${provider}: layanan sedang bermasalah (HTTP ${httpStatus})${detail ? ` — ${detail}` : ""}.`;
        return `${provider}: pemeriksaan ditolak (HTTP ${httpStatus})${detail ? ` — ${detail}` : ""}.`;
    }

    async function requestJson(url, provider) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        const startedAt = performance.now();
        try {
            const response = await fetch(url, {
                method: "GET",
                headers: { Accept: "application/json" },
                mode: "cors",
                credentials: "omit",
                cache: "no-store",
                signal: controller.signal
            });
            const raw = await response.text();
            let body = null;
            try {
                body = raw ? JSON.parse(raw) : null;
            } catch (_) {
                throw new Error(`${provider}: respons bukan JSON (HTTP ${response.status}).`);
            }
            if (!response.ok) throw new Error(describeApiError(body, response.status, provider));
            return { body, elapsedMs: performance.now() - startedAt };
        } catch (error) {
            if (error && error.name === "AbortError") {
                throw new Error(`${provider}: melewati batas waktu ${REQUEST_TIMEOUT_MS / 1000} detik.`);
            }
            if (error instanceof TypeError) {
                throw new Error(`${provider}: browser gagal mengakses layanan (jaringan/CORS).`);
            }
            throw error;
        } finally {
            clearTimeout(timeout);
        }
    }

    function makeObservation(info, elapsedMs, source, tls) {
        const onlinePlayers = Number(info.players);
        const maxPlayers = Number(info.maxPlayers);
        const checkedAt = Date.now();
        return {
            verdict: "online",
            status: "online",
            players: {
                online: Number.isFinite(onlinePlayers) && onlinePlayers >= 0 ? onlinePlayers : null,
                max: Number.isFinite(maxPlayers) && maxPlayers >= 0 ? maxPlayers : null
            },
            latencyMs: Math.max(0, Math.round(elapsedMs)),
            version: info.version || "Tidak diketahui",
            name: info.name || "ALVELIONS SMP",
            level: info.level || "",
            protocol: Number.isFinite(Number(info.protocol)) ? Number(info.protocol) : null,
            gameType: Number.isFinite(Number(info.gameType)) ? Number(info.gameType) : null,
            method: source === "iceFetch" ? "NetherNet HTTP /v1/join via iceFetch" : "NetherNet via mc-api",
            source,
            freshness: "current",
            checkedAt,
            observedAt: new Date(checkedAt).toISOString(),
            tls: tls === true
        };
    }

    function normalizeIceFetch(body, elapsedMs) {
        if (!body || typeof body !== "object") {
            throw new Error("iceFetch: respons kosong atau tidak valid.");
        }
        if (body.ok !== true) {
            const detail = body.error?.message || body.error || body.message || "server tidak mengirim metadata NetherNet";
            throw new Error(`iceFetch: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
        }

        const upstreamStatus = Number(body.status);
        if (!Number.isFinite(upstreamStatus) || upstreamStatus < 200 || upstreamStatus >= 300) {
            throw new Error(`iceFetch: endpoint NetherNet tidak merespons sukses (HTTP ${Number.isFinite(upstreamStatus) ? upstreamStatus : "tidak diketahui"}).`);
        }

        const info = body.info;
        if (!info || typeof info !== "object") {
            throw new Error("iceFetch: metadata /v1/join kosong atau tidak lengkap.");
        }
        return makeObservation(info, elapsedMs, "iceFetch", body.tls);
    }

    function firstDefined(objects, keys) {
        for (const object of objects) {
            if (!object || typeof object !== "object") continue;
            for (const key of keys) {
                if (object[key] !== undefined && object[key] !== null) return object[key];
            }
        }
        return undefined;
    }

    function normalizeMcApi(body, elapsedMs) {
        if (!body || typeof body !== "object") {
            throw new Error("mc-api: respons kosong atau bukan JSON object.");
        }

        const serverObject = body.server && typeof body.server === "object" ? body.server : null;
        const containers = [body.server, body.data, body.info, body].filter(Boolean);
        const online = firstDefined(containers, ["online", "isOnline"]);
        const textualStatus = firstDefined(containers, ["status"]);
        const statusText = typeof textualStatus === "string" ? textualStatus.toLowerCase() : "";
        const explicitOffline = online === false || statusText === "offline";
        const hasServerMetadata = (!!serverObject && Object.keys(serverObject).length > 0) || (!!firstDefined(containers, ["version", "gameVersion"]) && !!firstDefined(containers, ["players"]));
        const isOnline = !explicitOffline && (online === true || statusText === "online" || hasServerMetadata);
        if (!isOnline) {
            const detail = firstDefined(containers, ["error", "message", "detail"]);
            throw new Error(`mc-api: server tidak memberikan konfirmasi online${detail ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : "."}`);
        }

        const players = firstDefined(containers, ["players"]);
        const versionValue = firstDefined(containers, ["version", "gameVersion"]);
        const protocolValue = firstDefined(containers, ["protocol"]);
        const name = firstDefined(containers, ["name", "serverName", "hostname", "address"]);
        const latency = firstDefined(containers, ["latencyMs", "latency_ms", "latency"]);
        const level = firstDefined(containers, ["level", "world"]);
        const gameType = firstDefined(containers, ["gameType", "gameModeID"]);

        const info = {
            name: typeof name === "string" ? name : "ALVELIONS SMP",
            version: typeof versionValue === "string"
                ? versionValue
                : versionValue && (versionValue.name || versionValue.version) || "Tidak diketahui",
            protocol: Number(protocolValue ?? (versionValue && versionValue.protocol)),
            players: Number(players && typeof players === "object"
                ? (players.online ?? players.current ?? players.count)
                : firstDefined(containers, ["playerCount", "onlinePlayers"])),
            maxPlayers: Number(players && typeof players === "object"
                ? (players.max ?? players.maximum)
                : firstDefined(containers, ["maxPlayers", "max_players"])),
            level: typeof level === "string" ? level : "",
            gameType: Number(gameType)
        };
        const observation = makeObservation(info, Number.isFinite(Number(latency)) ? Number(latency) : elapsedMs, "mc-api", false);
        // Do not show a made-up ping/latency if the provider did not supply one.
        if (latency === undefined || latency === null) observation.latencyMs = Math.max(0, Math.round(elapsedMs));
        return observation;
    }

    async function fetchObservation() {
        const failures = [];
        try {
            const result = await requestJson(API_URL, "iceFetch");
            return normalizeIceFetch(result.body, result.elapsedMs);
        } catch (error) {
            failures.push(error?.message || String(error));
        }

        try {
            const result = await requestJson(FALLBACK_URL, "mc-api");
            return normalizeMcApi(result.body, result.elapsedMs);
        } catch (error) {
            failures.push(error?.message || String(error));
        }

        throw new Error(failures.join(" | ") || "Semua layanan pengecek gagal.");
    }

    function isCurrent(data) {
        if (!data || data.verdict !== "online" || data.freshness === "stale") return false;
        const checkedAt = Number(data.checkedAt);
        return Number.isFinite(checkedAt) && Date.now() - checkedAt <= CACHE_TTL_MS;
    }

    function canUseAsStale(data) {
        if (!data || data.verdict !== "online") return false;
        const checkedAt = Number(data.checkedAt);
        return Number.isFinite(checkedAt) && Date.now() - checkedAt <= CACHE_STALE_MS;
    }

    async function check(forceRefresh = false) {
        if (!forceRefresh && isCurrent(cachedObservation)) return cachedObservation;

        let staleObservation = canUseAsStale(cachedObservation) ? cachedObservation : null;
        if (!forceRefresh && !cachedObservation) {
            const stored = readStoredCache();
            if (stored && stored.data) {
                cachedObservation = stored.data;
                if (isCurrent(cachedObservation)) return cachedObservation;
                if (canUseAsStale(cachedObservation)) staleObservation = cachedObservation;
            }
        }

        if (inFlightRequest) return inFlightRequest;
        lastError = "";
        inFlightRequest = fetchObservation()
            .then(data => {
                cachedObservation = data;
                writeStoredCache(data);
                return data;
            })
            .catch(error => {
                lastError = error?.message || String(error);
                if (staleObservation) {
                    return {
                        ...staleObservation,
                        freshness: "stale",
                        lastCheckError: lastError
                    };
                }
                throw error;
            })
            .finally(() => { inFlightRequest = null; });
        return inFlightRequest;
    }

    window.AlvelionsBedrockStatus = {
        address: `${SERVER_HOST}:${SERVER_PORT}`,
        apiUrl: API_URL,
        fallbackUrl: FALLBACK_URL,
        checkerUrl: "https://icefetch.tools.kt04.com/",
        checkerSource: "icefetch-with-mc-api-fallback",
        check,
        isCurrent,
        getLastError: () => lastError,
        clearCache: () => {
            cachedObservation = null;
            lastError = "";
            try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
        }
    };
})();
