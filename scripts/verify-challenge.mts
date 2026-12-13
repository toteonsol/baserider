/**
 * Challenge link checks.
 *   npm run verify:challenge
 */
import { parseChallenge, buildChallengeUrl, compareChallenge, bannerLine, postText } from "../src/lib/game/challenge";

let failed = 0;
const check = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failed++;
};

const ok = parseChallenge("?vs=Papaya+Falcon&pts=1234&stock=TSLAc");
check("valid link parses", ok?.name === "Papaya Falcon" && ok.pts === 1234 && ok.stock === "TSLAc");
check("zero points ok", parseChallenge("vs=A&pts=0&stock=NFLXc")?.pts === 0);
check("max points ok", parseChallenge("vs=A&pts=10000000&stock=MSTRc")?.pts === 10_000_000);
for (const [label, q] of [
  ["missing vs", "pts=1&stock=TSLAc"],
  ["missing pts", "vs=A&stock=TSLAc"],
  ["missing stock", "vs=A&pts=1"],
  ["empty name", "vs=&pts=1&stock=TSLAc"],
  ["25-char name", `vs=${"a".repeat(25)}&pts=1&stock=TSLAc`],
  ["html name", "vs=%3Cscript%3E&pts=1&stock=TSLAc"],
  ["leading space", "vs=+A&pts=1&stock=TSLAc"],
  ["unicode name", "vs=%E2%80%94A&pts=1&stock=TSLAc"],
  ["negative pts", "vs=A&pts=-1&stock=TSLAc"],
  ["decimal pts", "vs=A&pts=1.5&stock=TSLAc"],
  ["over max", "vs=A&pts=10000001&stock=TSLAc"],
  ["hex pts", "vs=A&pts=0x10&stock=TSLAc"],
  ["exp pts", "vs=A&pts=1e3&stock=TSLAc"],
  ["unknown stock", "vs=A&pts=1&stock=AAPLc"],
  ["proto stock", "vs=A&pts=1&stock=__proto__"],
] as const) check(`rejects ${label}`, parseChallenge(q) === null);
check("24-char name ok", parseChallenge(`vs=${"a".repeat(24)}&pts=1&stock=TSLAc`) !== null);

const url = buildChallengeUrl("https://x.app/", { name: "Papaya Falcon", pts: 4321, stock: "GOOGLc" }, "hrabc123");
check("build has fields", !!url && url.startsWith("https://x.app/?vs=Papaya+Falcon&pts=4321&stock=GOOGLc&ref=hrabc123"));
const back = parseChallenge(new URL(url!).search);
check("round trip", back?.name === "Papaya Falcon" && back.pts === 4321 && back.stock === "GOOGLc");
check("build refuses bad name", buildChallengeUrl("https://x.app", { name: "<b>", pts: 1, stock: "TSLAc" }) === null);

const c = { name: "Neon Fox", pts: 1000, stock: "TSLAc" as const };
check("win line", compareChallenge(c, 1500).line === "You beat Neon Fox by 500");
check("lose line", compareChallenge(c, 400).line === "Neon Fox leads by 600. Ride again");
check("tie is a win", compareChallenge(c, 1000).won);
check("banner", bannerLine({ ...c, pts: 12345 }) === "Neon Fox scored 12,345 Cup points riding TSLA live. Same stock, right now. Beat it.");
check("post text", postText(12345, "TSLAc") === "I scored 12,345 Cup points riding TSLA live on Base. Beat me:");
check("no dashes in copy", ![bannerLine(c), postText(1, "TSLAc"), compareChallenge(c, 1).line].some((s) => /[–—]/.test(s)));

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("all challenge checks pass");
