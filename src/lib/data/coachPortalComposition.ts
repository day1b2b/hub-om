import { MongoClient } from "mongodb";
import { configuredMongoUri, mongoConnectionOptions } from "../mongodb/connection";
import { requireMongoShadowComposition, type MongoCompositionEnvironment } from "./mongoShadowComposition";
interface Client { connect(): Promise<unknown>; close(): Promise<void> }
interface Runtime { run<T>(work: () => Promise<T>): Promise<T> }
export interface CoachPortalCompositionDependencies { createClient(environment: MongoCompositionEnvironment): Client; openRuntime(input: { client: Client; databaseName: string; namespace: string; allowShadowWrites: true }): Promise<Runtime> }
// 요청마다 MongoClient를 새로 열고 닫으면 매 요청에 연결·핸드셰이크 비용이 더해진다. 프로덕션(단일 컨테이너)에서는
// URI별로 연결을 한 번만 만들어 드라이버 풀(maxPoolSize)을 유지·재사용하고, 요청 끝에서 닫지 않는다. 테스트·개발에서는
// 기존처럼 요청마다 생성·종료해 격리를 지킨다(readCache가 프로덕션 전용인 것과 같은 방식). import 시점에 만들지 않으므로
// env만 켜도 데이터 소스가 바뀌지 않는다는 기존 보장은 그대로다 — 실제 mongodb-shadow 요청이 올 때만 지연 생성된다.
const sharedMongoClients = new Map<string, MongoClient>();
function shouldReuseMongoClient(environment: MongoCompositionEnvironment): boolean {
  return environment.NODE_ENV === "production" && environment.MONGO_SHARED_CLIENT_DISABLED !== "1";
}
function reusedMongoClient(environment: MongoCompositionEnvironment): MongoClient {
  const uri = configuredMongoUri(environment);
  let client = sharedMongoClients.get(uri);
  if (!client) { client = new MongoClient(uri, mongoConnectionOptions()); sharedMongoClients.set(uri, client); }
  // close는 무효화해 공용 연결을 요청 끝에서 닫지 않는다. connect 실패 시 캐시에서 비워 다음 요청이 새로 연결하게 한다.
  return new Proxy(client, {
    get(target, property, receiver) {
      if (property === "close") return async () => {};
      if (property === "connect") return async () => {
        try { return await target.connect(); }
        catch (error) { if (sharedMongoClients.get(uri) === target) sharedMongoClients.delete(uri); throw error; }
      };
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
const defaults: CoachPortalCompositionDependencies = { createClient: environment => shouldReuseMongoClient(environment) ? reusedMongoClient(environment) : new MongoClient(configuredMongoUri(environment), mongoConnectionOptions()), openRuntime: async input => { const { openMongoCoachPortalRuntime } = await import("./mongoCoachPortalRuntime"); return openMongoCoachPortalRuntime({ ...input, client: input.client as MongoClient }); } };
export async function runCoachPortalRequest<T>(work: () => Promise<T>, environment: MongoCompositionEnvironment = process.env, dependencies: CoachPortalCompositionDependencies = defaults): Promise<T> {
  const backend = environment.COACH_PORTAL_BACKEND?.trim() || "postgres";
  if (backend === "postgres") return work();
  if (backend !== "mongodb-shadow") throw new Error("COACH_PORTAL_COMPOSITION_FAILED");
  let client: Client | undefined;
  try { const { databaseName, namespace } = requireMongoShadowComposition(environment); client = dependencies.createClient(environment); await client.connect(); const runtime = await dependencies.openRuntime({ client, databaseName, namespace, allowShadowWrites: true }); return await runtime.run(work); }
  catch (error) { const digest = error instanceof Error ? (error as Error & { digest?: unknown }).digest : undefined; if (digest === "NEXT_HTTP_ERROR_FALLBACK;404" || (typeof digest === "string" && /^NEXT_REDIRECT;(?:replace|push);.*;(?:303|307|308);$/.test(digest))) throw error; throw new Error("COACH_PORTAL_COMPOSITION_FAILED"); }
  finally { if (client) try { await client.close(); } catch {} }
}
