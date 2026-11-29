// Builds public/places.json: the place list behind the 天气 city search (shared/features/places.ts).
//   node scripts/build-places.mjs        (downloads the sources into .cache/places, then writes the list)
//
// Sources (all public, attribution in README):
// - 和风天气 QWeather LocationList: every Chinese city, district and county with Chinese names and coordinates,
//   plus Hong Kong, Macao and Taiwan (China-City-List), and scenic spots (POI-Scenic-List).
// - GeoNames cities15000 (CC BY 4.0): cities abroad with Chinese aliases and their population.
// - OpenCC TSCharacters (Apache-2.0): traditional → simplified, so 紐約 is also found as 纽约.
//
// Row format (compact JSON): [name, adm, country, lat, lon, rank, kind, ...aliases]
//   kind: 0 city · 1 district / county · 2 scenic spot · 3 city abroad; rank orders equally good matches.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

const CACHE = ".cache/places";
const OUT = "public/places.json";
const SOURCES = {
	china: "https://raw.githubusercontent.com/qwd/LocationList/master/China-City-List-latest.csv",
	scenic: "https://raw.githubusercontent.com/qwd/LocationList/master/POI-Scenic-List-latest.csv",
	world: "https://download.geonames.org/export/dump/cities15000.zip",
	t2s: "https://raw.githubusercontent.com/BYVoid/OpenCC/master/data/dictionary/TSCharacters.txt",
};

async function source(name) {
	mkdirSync(CACHE, { recursive: true });
	const file = `${CACHE}/${SOURCES[name].split("/").pop()}`;
	if (!existsSync(file)) {
		const res = await fetch(SOURCES[name]);
		if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
		writeFileSync(file, Buffer.from(await res.arrayBuffer()));
	}
	return readFileSync(file);
}

/** The only file in a zip (stored or deflated), read through the central directory. */
function unzipOne(buf) {
	const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
	const cd = buf.readUInt32LE(eocd + 16);
	const method = buf.readUInt16LE(cd + 10);
	const size = buf.readUInt32LE(cd + 20);
	const local = buf.readUInt32LE(cd + 42);
	const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
	const data = buf.subarray(start, start + size);
	return method === 0 ? data : inflateRawSync(data);
}

/** RFC 4180 rows: quoted fields may hold commas ("Taiwan, Province of China"). */
function csv(text) {
	const out = [];
	for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
		if (!line) continue;
		const row = [];
		let field = "";
		let quoted = false;
		for (let i = 0; i < line.length; i++) {
			const c = line[i];
			if (quoted) {
				if (c === '"' && line[i + 1] === '"') {
					field += '"';
					i++;
				} else if (c === '"') quoted = false;
				else field += c;
			} else if (c === '"') quoted = true;
			else if (c === ",") {
				row.push(field);
				field = "";
			} else field += c;
		}
		row.push(field);
		out.push(row);
	}
	return out;
}

const round = (v) => Math.round(Number(v) * 1000) / 1000;
const han = /^[\u3400-\u9fff\uf900-\ufaff]+$/;
/** 北京市 → 北京, 阿坝藏族羌族自治州 stays (only these suffixes, and only when two characters remain). */
const short = (s) => {
	const m = /^(.{2,}?)(特别行政区|市|省)$/.exec(s);
	return m ? m[1] : s;
};

const [chinaRaw, scenicRaw, worldZip, t2sRaw] = await Promise.all(Object.keys(SOURCES).map(source));

const t2s = new Map();
for (const line of t2sRaw.toString("utf8").split("\n")) {
	if (!line || line.startsWith("#")) continue;
	const [from, to] = line.split("\t");
	if (from && to) t2s.set(from, to.split(" ")[0]);
}
const simplify = (s) => [...s].map((c) => t2s.get(c) ?? c).join("");

const rows = [];

// China, Hong Kong, Macao, Taiwan. A city's own row (name = its prefecture or province) ranks above districts.
const china = csv(chinaRaw.toString("utf8"));
const head = china.findIndex((r) => r[0] === "Location_ID");
for (const r of china.slice(head + 1)) {
	const [, en, zh, cc, , , , adm1, , adm2, , lat, lon] = r;
	if (!zh || !lat) continue;
	const province = zh === short(adm1);
	const city = province || zh === short(adm2);
	const adm = city ? (province ? "" : adm1) : adm2 === adm1 ? adm1 : `${short(adm1)} ${adm2}`;
	rows.push([zh, adm, cc, round(lat), round(lon), province ? 100 : city ? 80 : 40, city ? 0 : 1, ...(en ? [en] : [])]);
}

// Scenic spots (鼓浪屿, 九寨沟风景区…).
const scenic = csv(scenicRaw.toString("utf8"));
const sHead = scenic.findIndex((r) => r[0] === "POI_ID");
for (const r of scenic.slice(sHead + 1)) {
	const [, , zh, lat, lon, cc, , , , , adm1, , adm2] = r;
	if (!zh || !lat) continue;
	rows.push([zh, adm2 && adm2 !== adm1 ? `${adm1} ${adm2}` : adm1, cc, round(lat), round(lon), 30, 2]);
}

// Cities abroad with a Chinese name: 100k+ people, or a capital / first-level seat.
const covered = new Set(["CN", "HK", "MO", "TW"]);
for (const line of unzipOne(worldZip).toString("utf8").split("\n")) {
	const f = line.split("\t");
	if (f.length < 15 || covered.has(f[8])) continue;
	const pop = Number(f[14]) || 0;
	if (pop < 100_000 && f[7] !== "PPLC" && f[7] !== "PPLA") continue;
	const cjk = [...new Set((f[3] || "").split(",").filter((a) => han.test(a)))];
	if (!cjk.length) continue;
	// The display name: the simplified spelling most aliases agree on once traditional characters and a trailing 市 / 都
	// are set aside (東京 + 东京 + 東京都 → 东京; 亞美達巴德 + 亚美达巴德 beat a one-off 阿哇), shortest on a tie.
	const groups = new Map();
	for (const a of cjk) {
		const s = simplify(a);
		const key = s.length > 2 ? s.replace(/[市都]$/, "") : s;
		const g = groups.get(key) ?? { count: 0, names: new Set() };
		g.count++;
		g.names.add(s);
		groups.set(key, g);
	}
	const best = [...groups.values()].sort((a, b) => b.count - a.count || Math.min(...[...a.names].map((n) => n.length)) - Math.min(...[...b.names].map((n) => n.length)))[0];
	const name = [...best.names].sort((a, b) => a.length - b.length)[0];
	const aliases = [...new Set([...cjk.map(simplify), ...cjk, f[1]])].filter((a) => a !== name);
	rows.push([name, "", f[8], round(f[4]), round(f[5]), Math.round(20 + Math.log10(Math.max(pop, 10)) * 8), 3, ...aliases]);
}

writeFileSync(OUT, JSON.stringify({ v: 1, built: new Date().toISOString().slice(0, 10), places: rows }));
const kinds = [0, 1, 2, 3].map((k) => rows.filter((r) => r[6] === k).length);
console.log(`${OUT}: ${rows.length} places (city ${kinds[0]}, district ${kinds[1]}, scenic ${kinds[2]}, abroad ${kinds[3]}), ${Math.round(readFileSync(OUT).length / 1024)} KB`);
