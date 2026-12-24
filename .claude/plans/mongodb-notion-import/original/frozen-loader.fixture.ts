import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

interface Edge { specifier: string; target?: string; typeOnly: boolean; external?: boolean }
interface Entry { originPath: string; frozenPath: string; sha256: string; role: string; runtimeImports: string[]; edges: Edge[] }
const manifest = JSON.parse(readFileSync(new URL("./closure-manifest.txt", import.meta.url), "utf8")) as {
  baseline: string; roots: string[]; files: Entry[]; externalPackagesOrBuiltins: string[];
};
const entries = new Map(manifest.files.map(row => [row.originPath, row]));
export function frozenBytes(origin: string) {
  const entry = entries.get(origin); assert.ok(entry, `unregistered frozen file: ${origin}`);
  const bytes = readFileSync(new URL(entry.frozenPath, import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), entry.sha256, origin);
  return bytes;
}
export function verifyClosure() {
  assert.equal(manifest.baseline, "093f585b444197c6b0442a3880469fd0d6a0502b");
  for (const row of manifest.files) frozenBytes(row.originPath);
  for (const origin of ["package.json", "package-lock.json", "prisma/schema.prisma", "scripts/ts-loader.mjs"]) {
    const actual = createHash("sha256").update(readFileSync(new URL(`../../../../${origin}`, import.meta.url))).digest("hex");
    const approved = origin === "prisma/schema.prisma"
      ? new Set([entries.get(origin)!.sha256, "8fcf10549e3c5559eea5fd0e6f096da70f6b4d832291bb70edca7202c3610c85", "b1e2c5ae34adfd263e2b1b6516c765ccd003e730fcbbd3420400f50862a9a440", "bf3c956c6e78ac5cad4c869bb0da0e82bc84ed171b339726c8a8b2574ab257b1", "0a9358ca6f01ee0823744f5aad9e5e1166162ecdecbac425c5085e7dfc845e79", "a317a3bca275f9dafb68bfb5a811efd4220875576e42cb6edeca7fda18b71142", "de92471573d1b2a56f1a1c6dc50e035c0187b74e10baf10d43aab31c227c160d", "1d4ca141c1eae00d931c1f2b877c269cbb7bd1bda53961cfb979ba9e800484fb", "d18605fba5ea31c69978803c28a0881f10e6f26117cab58afbf1a09f13cb3411", "ee99e363bddac76f5ebcc6532f5b7143e828ed750811fbfb0aacce3a3cc4cf97", "0ffecfe31d47fa320c04e2a43ec8b39512aef81c4765037b042e048e5b120bb8", "0efd588df1222bc2698b1de105fbf9ecca7f7a69b62514d370d3cec482ba7430", "aefb42e27f29673028b2f4b97e4a265da57c2e20601fdfbd63a4cb03faf8564b", "b0385a1b2fa2d3b12a31ab19fb2a81385b843858b43c17c535bc1cd1ec22b574", "d492b2fc699e51638533b5f2eb41d8d730d8d6f7bfb1df0ac0d78be748eeb9b5", "cb2dc13281d74c7e52c04fb65f7a2940f0c249a9fe9d301f049c22548b37c26c", "7e6b73b85b1e553e2e16ae0ea87ec55d33752ad38a20d3b8d792311ce295a419", "f9ae1f85afb04e88f47dfc3330432c2b0e8b88f126e78dd7ad44f905dcaf195b", "cfe8aa3ec3cc4d5c173229791cc16afafc1fd3636f3639d354f0c11052ef7ce7", "a357b1bb4ed0ed31147faff0417efe777adbb39c593be9266622f430266019e5", "dd93ad831ed676773ce9bc25df767f98ad39f4e1c22786d343e3bedca1896454", "eca2eb45d7aecfe5d29c38dea05f21e1b16e76dfb8ba1a9dfa305923a8b93138", "f5da3b4422e316f29660592231424e26136aae279a389f198c03f3f67f2b61b1", "c890b9698f208dbdc4ab36258bc182475e99bd772eb617f729ec92c1917fa038", "6657b82e305b025d059fca530ba145d25e195032c24a1487d823cd182b0ee469", "ca42c53abad084f8a8f46ad5a96771261da301cce65fb4b99c3f14d436a696d1", "30b2936284fcbcf90b116a9ada580be2dad0cbd817fddece90a7d0a76866843f"])
      : origin === "package.json"
        ? new Set([entries.get(origin)!.sha256, "f125e516ba1cfdc828582519650ae8a3a1f19d09e24ea27b4a31bf3e1abbef14", "db7b820da07179e8bb496b16cc29d4eb7ce6008001a499d17e49ae2b927aecf9", "1e91e98faddcf3d0eead152d96efce12cd72915bff73800edda7fda78333ef7c", "8e54113fcd8a886991f3eb3a967d38c60043985b097e6cd42bfac74bd2a9b7c5", "45f5cd83a389d4a5a595d56771b6abf3634bc5fc7d0f6ba12850fc962a2b4121", "0416dc30e09104576c427ef180169adab6891ae56aa6d1e1ac8fbd1792cfc301", "39cf5f3d6f937343663c55cd2b22d8f53d3df6d53a4d5ae532fd7d52b9e88d80", "bb4e454e99c523037b906df304ec2beafa0a6c36353fff6f2fa6c7ae567be32f", "a7c6f5e6ff6761d56cacec1f5660557c19b2974ffc4529d9254d7712b0502534", "e37e84bd72a5cd680e73ea886adb332aae037ed76819899be4edfc0eebf14339", "e19e695a4b84ff2515be736c5dda73d2757b40127e89611950fa88cd081a8703", "80a7d184299e474dbbbc9cc41b221760bf5fa08248b8929b3c7861b71b9aa1a5", "0ab30d701f862af5041b08b0a9a43c8186dfff7cb7e41162a27cee77d6258d48", "1f722b2c1b19193aa9cc22c8469b2bc063e7ffb27016d86d7f64996390cfdcf8", "a9b7dd1664341978ebb9a4105e281fbb3e134deb4dff4890cc02aa52e3c8d06e", "566ddd1e7cd395de2db34a6c4764a8989e6d1de7a32a4974636d5b3dc713f074"])
        : origin === "package-lock.json"
          ? new Set([entries.get(origin)!.sha256, "d0f363d9567760347fd1b342be55e93db815e436a719bc3fc8db27489dc636c2", "0d1ab2642e2856254e5fa492471420b6c301d3e3561ffeee9421c901d9ebcbbb", "a9d6d1edd551373ce697cd19a70d749f3f6e53fedd90e82c593c593b22790702", "1a30f6a5ba8739808bc90cd40f5a05ec88763b4c5daf34dc1ff05a1ec1fad88f", "ca7c11157294c6d3b94ff934f5bbe45f0f21ecde391bcc61566cae945e3a805b"])
          : new Set([entries.get(origin)!.sha256]);
    assert.ok(approved.has(actual), `actual runtime drift: ${origin}`);
  }
  return manifest;
}
const urls = new Map<string, string>(), origins = new Map<string, string>();
function urlFor(origin: string): string {
  const cached = urls.get(origin); if (cached) return cached;
  assert.ok(!origin.endsWith(".tsx"), "page bytes are frozen; JSX page execution is a later oracle, not this PG gate");
  const bytes = frozenBytes(origin), json = origin.endsWith(".json");
  const source = json ? bytes.toString() : stripTypeScriptTypes(bytes.toString(), { mode: "strip", sourceUrl: origin });
  const url = `data:${json ? "application/json" : "text/javascript"};base64,${Buffer.from(source).toString("base64")}#${encodeURIComponent(origin)}`;
  urls.set(origin, url); origins.set(url, origin); return url;
}
let installed = false;
export function installFrozenResolver(authURL?: string) {
  if (installed) return;
  verifyClosure(); installed = true;
  registerHooks({ resolve(specifier, context, nextResolve) {
    const parent = origins.get(context.parentURL ?? "");
    if (!parent) return nextResolve(specifier, context);
    const edge = entries.get(parent)!.edges.find(row => row.specifier === specifier && !row.typeOnly);
    assert.ok(edge, `undeclared frozen edge: ${parent} -> ${specifier}`);
    if (edge.target === "src/auth.ts" && authURL) return { url: authURL, shortCircuit: true };
    if (edge.target) return { url: urlFor(edge.target), shortCircuit: true };
    assert.ok(edge.external && manifest.externalPackagesOrBuiltins.includes(specifier));
    return nextResolve(["next/server", "next/navigation", "next/cache"].includes(specifier) ? `${specifier}.js` : specifier, { ...context, parentURL: import.meta.url });
  } });
}
export async function frozen<T>(origin: string): Promise<T> { installFrozenResolver(); return import(urlFor(origin)) as Promise<T>; }
export const migrationNames = () => manifest.files.map(row => row.originPath).filter(value => /^prisma\/migrations\/.*\/migration\.sql$/.test(value)).sort();
