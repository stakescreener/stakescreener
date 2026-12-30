<?php
/*
 * eth-logs.php - StakeScreener: server-side proxy for Ethereum event logs (Blockscout getLogs), Dec 2026.
 *
 * Blockscout now limits keyless use of eth.blockscout.com/api to 10 requests per ~11 minutes per IP,
 * which stops the Ethereum stake history in app.js. gp-ethsrc.js sends those calls here instead.
 * This proxy only answers module=logs&action=getLogs for the HEX and HSIM contracts, adds the site's
 * API key (stored outside the web root, never sent to the browser), caches answers for 10 minutes
 * and limits requests per visitor. app.js is unchanged.
 *
 * 30 Dec 2026: queries that name a wallet (topic1-topic3) are accepted only as POST, so wallet addresses do not
 * appear in the web server's access log. GET stays for queries without a wallet (monitoring).
 */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const UPSTREAM  = 'https://api.blockscout.com/v2/api';   // Blockscout PRO API (key: proapi_...); chain_id=1 = Ethereum
const CACHE_TTL = 600;            // seconds
const RATE_MAX  = 120;            // requests per visitor ...
const RATE_WIN  = 60;             // ... per this many seconds
const ALLOWED_CONTRACTS = [
    '0x2b591e99afe9f32eaa6214f7b7629768c40eeb39', // HEX
    '0x8bd3d1472a656e312e94fb1bbdd599b8c51d18e3', // HSIM (Hedron)
];

function reply(int $code, array $body): void {
    http_response_code($code);
    echo json_encode($body, JSON_UNESCAPED_SLASHES);
    exit;
}
function fail(int $code, string $msg): void {
    reply($code, ['status' => '0', 'message' => $msg, 'result' => null]);
}

// Daily usage counter (UTC day) for the watchdog report. Never blocks or breaks a request.
function count_use(string $dir, string $field): void {
    $f = $dir . '/stevec-' . gmdate('Y-m-d') . '.json';
    $fh = @fopen($f, 'c+');
    if (!$fh) return;
    if (flock($fh, LOCK_EX)) {
        $raw = stream_get_contents($fh);
        $s = $raw ? json_decode($raw, true) : null;
        if (!is_array($s)) $s = ['klici' => 0, 'zadetki' => 0, 'napake' => 0];
        $s[$field] = (int)($s[$field] ?? 0) + 1;
        ftruncate($fh, 0); rewind($fh); fwrite($fh, json_encode($s));
        flock($fh, LOCK_UN);
    }
    fclose($fh);
}

$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method !== 'GET' && $method !== 'POST') fail(405, 'Only GET or POST');

$private = dirname(__DIR__) . '/stakescreener-zasebno';

// ---------- validate the query: only what app.js sends ----------
$q = $method === 'POST' ? $_POST : $_GET;
if ($method === 'GET' && (isset($q['topic1']) || isset($q['topic2']) || isset($q['topic3']))) fail(405, 'Use POST for wallet queries');
if (($q['module'] ?? '') !== 'logs' || ($q['action'] ?? '') !== 'getLogs') fail(400, 'Only module=logs&action=getLogs');
$address = strtolower((string)($q['address'] ?? ''));
if (!in_array($address, ALLOWED_CONTRACTS, true)) fail(400, 'Contract not allowed');
$fromBlock = (string)($q['fromBlock'] ?? '0');
$toBlock   = (string)($q['toBlock'] ?? 'latest');
if (!preg_match('/^\d{1,10}$/', $fromBlock)) fail(400, 'Bad fromBlock');
if ($toBlock !== 'latest' && !preg_match('/^\d{1,10}$/', $toBlock)) fail(400, 'Bad toBlock');
$page   = (string)($q['page'] ?? '1');
$offset = (string)($q['offset'] ?? '1000');
if (!preg_match('/^\d{1,4}$/', $page) || !preg_match('/^\d{1,4}$/', $offset) || (int)$offset > 1000) fail(400, 'Bad page/offset');

$params = ['module' => 'logs', 'action' => 'getLogs', 'address' => $address,
           'fromBlock' => $fromBlock, 'toBlock' => $toBlock];
foreach (['topic0', 'topic1', 'topic2', 'topic3'] as $t) {
    if (!isset($q[$t])) continue;
    $v = strtolower((string)$q[$t]);
    if (!preg_match('/^0x[0-9a-f]{64}$/', $v)) fail(400, 'Bad ' . $t);
    $params[$t] = $v;
}
foreach (['topic0_1_opr', 'topic0_2_opr', 'topic0_3_opr', 'topic1_2_opr', 'topic1_3_opr', 'topic2_3_opr'] as $o) {
    if (!isset($q[$o])) continue;
    $v = (string)$q[$o];
    if ($v !== 'and' && $v !== 'or') fail(400, 'Bad ' . $o);
    $params[$o] = $v;
}
$params['page'] = $page;
$params['offset'] = $offset;
$query = http_build_query($params);

// ---------- per-visitor limit (only counts calls that are not served from cache) ----------
// The file name is a keyed hash that changes every day, so the IP address cannot be read back from it.
function rate_ok(string $dir, string $secret): bool {
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $f = $dir . '/omejitev/' . hash_hmac('sha256', $ip, $secret . gmdate('Y-m-d'));
    $now = time();
    $s = ['t' => $now, 'n' => 0];
    $fh = @fopen($f, 'c+');
    if (!$fh) return true;
    flock($fh, LOCK_EX);
    $raw = stream_get_contents($fh);
    $old = $raw ? json_decode($raw, true) : null;
    if (is_array($old) && ($now - (int)$old['t']) < RATE_WIN) $s = $old;
    $s['n'] = (int)$s['n'] + 1;
    ftruncate($fh, 0); rewind($fh); fwrite($fh, json_encode($s));
    flock($fh, LOCK_UN); fclose($fh);
    return $s['n'] <= RATE_MAX;
}

// ---------- cache ----------
$cacheFile = $private . '/cache/' . hash('sha256', $query) . '.json';
if (is_file($cacheFile) && (time() - filemtime($cacheFile)) < CACHE_TTL) {
    header('X-SS-Cache: hit');
    count_use($private, 'zadetki');
    readfile($cacheFile);
    exit;
}
$key = @file_get_contents($private . '/blockscout.key');
$key = $key === false ? '' : trim($key);
if ($key === '') fail(503, 'Proxy not configured');
if (!rate_ok($private, $key)) fail(429, 'Too many requests, try again in a minute');

// ---------- upstream ----------
// The Free plan allows 5 requests/second; app.js fires several queries at once and gives up on one after 15 s.
// 19 Dec 2026: each call only RESERVES a time slot (at least 0.22 s after the previous slot, about 4.5 per
// second) under a short file lock and then runs in parallel with the others. Before, the lock was held for the
// whole upstream call, so 12 parallel queries took up to 47 s and app.js fell back to the slow public-RPC scan.
// Calls are still retried on 429/5xx, so the browser rarely sees a failure.
const SLOT_SPACING = 0.22;
function reserve_slot(string $dir): void {
    $lock = @fopen($dir . '/upstream.lock', 'c+');
    if (!$lock) return;
    flock($lock, LOCK_EX);
    rewind($lock);
    $last = (float)stream_get_contents($lock);
    $now = microtime(true);
    $slot = max($now, $last + SLOT_SPACING);
    ftruncate($lock, 0); rewind($lock); fwrite($lock, sprintf('%.6F', $slot)); fflush($lock);
    flock($lock, LOCK_UN); fclose($lock);
    if ($slot > $now) usleep((int)(($slot - $now) * 1e6));
}
function upstream(string $url, string $dir): array {
    $body = false; $http = 0;
    for ($try = 0; $try < 4; $try++) {
        reserve_slot($dir);
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20, CURLOPT_CONNECTTIMEOUT => 8,
                                CURLOPT_USERAGENT => 'StakeScreener/1.0 (+https://stakescreener.com)']);
        $body = curl_exec($ch);
        $http = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        count_use($dir, 'klici');                                  // every call to Blockscout costs credits
        if ($body !== false && $http === 200) break;
        if ($http !== 429 && $http < 500 && $http !== 0) break;   // real error: do not retry
        usleep(700000 * ($try + 1));
    }
    return [$body, $http];
}
[$body, $http] = upstream(UPSTREAM . '?chain_id=1&' . $query . '&apikey=' . rawurlencode($key), $private);
if ($body === false || $http !== 200) { count_use($private, 'napake'); fail(502, 'Upstream HTTP ' . $http); }
$j = json_decode((string)$body, true);
if (!is_array($j) || !isset($j['status'])) fail(502, 'Upstream bad answer');
$okToCache = $j['status'] === '1' || in_array($j['message'] ?? '', ['No records found', 'No logs found'], true);
if ($okToCache) {
    @file_put_contents($cacheFile . '.tmp', $body, LOCK_EX);
    @rename($cacheFile . '.tmp', $cacheFile);
    if (mt_rand(1, 10) === 1) {           // regular cleanup of old cache files
        foreach (glob($private . '/cache/*.json') ?: [] as $f) if (time() - @filemtime($f) > 86400) @unlink($f);
        foreach (glob($private . '/omejitev/*') ?: [] as $f) if (time() - @filemtime($f) > 3600) @unlink($f);
    }
}
header('X-SS-Cache: miss');
echo $body;
