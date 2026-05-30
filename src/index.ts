import { createHash } from "node:crypto";
import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-gdelt-documents";
const VERSION = "0.1.0";
const SUBJECT_KIND = "gdelt.document";
const DEFAULT_API_URL = "https://api.gdeltproject.org/api/v2/doc/doc";
const DEFAULT_QUERY = "climate change";
const DEFAULT_TIMESPAN = "1day";
const DEFAULT_SORT = "datedesc";

interface Config {
  apiUrl: string;
  query: string;
  timespan: string;
  sort: string;
  localQuery?: string;
  limit: number;
}

interface GdeltArticle {
  url?: string;
  url_mobile?: string;
  title?: string;
  seendate?: string;
  socialimage?: string;
  domain?: string;
  language?: string;
  sourcecountry?: string;
}

interface GdeltResponse {
  articles?: GdeltArticle[];
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).trim();
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readConfig(): Config {
  return {
    apiUrl: normalizeUrl(optionalEnv("GDELT_API_URL"), DEFAULT_API_URL),
    query: optionalEnv("GDELT_QUERY") ?? DEFAULT_QUERY,
    timespan: optionalEnv("GDELT_TIMESPAN") ?? DEFAULT_TIMESPAN,
    sort: optionalEnv("GDELT_SORT") ?? DEFAULT_SORT,
    localQuery: optionalEnv("GDELT_LOCAL_QUERY"),
    limit: readPositiveInt(optionalEnv("GDELT_LIMIT"), 25, 250),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function normalizeLabelValue(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "unknown";
}

function hashPart(value: string, length = 24): string {
  return createHash("sha256").update(value).digest("hex").slice(0, length);
}

function articleUrl(article: GdeltArticle): string {
  return article.url ?? "";
}

function articleHash(article: GdeltArticle): string {
  return hashPart(articleUrl(article));
}

function documentSubjectId(article: GdeltArticle): string {
  return `${SUBJECT_KIND}:${encodePart(articleHash(article))}`;
}

function parseDocumentSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const value = decodePart(raw).trim();
  if (!/^[a-f0-9]{8,64}$/.test(value)) throw new Error(`expected id '${SUBJECT_KIND}:<url-hash>', got '${id}'`);
  return value;
}

function toIsoFromGdelt(value: string | undefined): string | undefined {
  const match = value?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second] = match;
  return `${year}-${month}-${day}T${hour}:${minute}:${second}Z`;
}

function nativeStatus(article: GdeltArticle): string {
  return article.language ? `language:${normalizeLabelValue(article.language)}` : "article";
}

function statusFromArticle(_article: GdeltArticle): SubjectStatus {
  return "done";
}

function priorityFromArticle(article: GdeltArticle): number {
  if (article.socialimage) return 2;
  return 3;
}

function labelsFromArticle(article: GdeltArticle): string[] {
  const labels = new Set<string>(["gdelt", "gdelt-doc-2", "article", nativeStatus(article)]);
  if (article.domain) labels.add(`domain:${normalizeLabelValue(article.domain)}`);
  if (article.language) labels.add(`language:${normalizeLabelValue(article.language)}`);
  if (article.sourcecountry) labels.add(`source-country:${normalizeLabelValue(article.sourcecountry)}`);
  if (article.socialimage) labels.add("has-image");
  return [...labels];
}

function titleFromArticle(article: GdeltArticle): string {
  return article.title ?? article.domain ?? articleUrl(article);
}

function descriptionFromArticle(config: Config, article: GdeltArticle): string | undefined {
  return [
    article.domain,
    article.sourcecountry,
    article.language,
    toIsoFromGdelt(article.seendate),
    `query:${config.query}`,
  ].filter(Boolean).join(" | ");
}

function subjectFromArticle(config: Config, article: GdeltArticle, fetchedAt = new Date().toISOString()): Subject {
  const timestamp = toIsoFromGdelt(article.seendate) ?? fetchedAt;
  return {
    id: documentSubjectId(article),
    kind: SUBJECT_KIND,
    title: titleFromArticle(article),
    description: descriptionFromArticle(config, article),
    status: statusFromArticle(article),
    created_at: timestamp,
    updated_at: timestamp,
    labels: labelsFromArticle(article),
    assignee: article.domain,
    url: articleUrl(article) || undefined,
    native_status: nativeStatus(article),
    priority: priorityFromArticle(article),
    custom: {
      url_hash: articleHash(article),
      url: article.url,
      url_mobile: article.url_mobile,
      domain: article.domain,
      language: article.language,
      sourcecountry: article.sourcecountry,
      seendate: article.seendate,
      seen_at: toIsoFromGdelt(article.seendate),
      socialimage: article.socialimage,
      query: config.query,
      timespan: config.timespan,
      sort: config.sort,
      raw: article,
    },
  };
}

function articlesFromResponse(response: GdeltResponse): GdeltArticle[] {
  return response.articles ?? [];
}

function matchesConfiguredFilters(config: Config, article: GdeltArticle): boolean {
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    articleHash(article),
    article.url,
    article.url_mobile,
    article.title,
    article.seendate,
    article.domain,
    article.language,
    article.sourcecountry,
    config.query,
    config.timespan,
    config.sort,
  ].join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, article: GdeltArticle, params: SubjectListParams): boolean {
  if (!articleUrl(article) || !matchesConfiguredFilters(config, article)) return false;
  const subject = subjectFromArticle(config, article);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class GdeltDocumentsClient {
  constructor(private readonly config: Config) {}

  async requestJson(): Promise<GdeltResponse> {
    const url = new URL(this.config.apiUrl);
    url.searchParams.set("query", this.config.query);
    url.searchParams.set("mode", "artlist");
    url.searchParams.set("format", "json");
    url.searchParams.set("maxrecords", String(this.config.limit));
    url.searchParams.set("timespan", this.config.timespan);
    url.searchParams.set("sort", this.config.sort);
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`GDELT DOC API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as GdeltResponse;
  }

  async list(): Promise<GdeltArticle[]> {
    return articlesFromResponse(await this.requestJson());
  }

  async get(parsedHash: string): Promise<GdeltArticle> {
    const found = (await this.list()).find((article) => articleHash(article) === parsedHash);
    if (!found) throw new Error(`GDELT document not found in current configured result page: ${parsedHash}`);
    return found;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: GdeltDocumentsClient; config: Config } | null = null;
  const runtime = (): { client: GdeltDocumentsClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new GdeltDocumentsClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const articles = await client.list();
      return {
        subjects: articles.filter((article) => matchesFilters(config, article, params)).map((article) => subjectFromArticle(config, article)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromArticle(config, await client.get(parseDocumentSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["article", "language:english", "language:arabic", "language:spanish", "language:french", "language:german"],
        status_dispatch_hints: [{ native_status: "article", status: "done" }],
        custom_fields: ["url_hash", "url", "url_mobile", "domain", "language", "sourcecountry", "seendate", "seen_at", "socialimage", "query", "timespan", "sort", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  GdeltDocumentsClient,
  articleHash,
  articleUrl,
  articlesFromResponse,
  descriptionFromArticle,
  documentSubjectId,
  labelsFromArticle,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  parseDocumentSubjectId,
  priorityFromArticle,
  statusFromArticle,
  subjectFromArticle,
  titleFromArticle,
  toIsoFromGdelt,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "GDELT DOC 2.0 news documents subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "GDELT_QUERY", description: `Optional GDELT DOC 2.0 search query. Defaults to ${DEFAULT_QUERY}.`, required: false },
    { name: "GDELT_API_URL", description: `Optional GDELT DOC 2.0 API URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "GDELT_TIMESPAN", description: `Optional GDELT timespan such as 1day, 1week, or 24h. Defaults to ${DEFAULT_TIMESPAN}.`, required: false },
    { name: "GDELT_SORT", description: `Optional GDELT sort mode. Defaults to ${DEFAULT_SORT}.`, required: false },
    { name: "GDELT_LOCAL_QUERY", description: "Optional local text query applied to GDELT documents after fetch.", required: false },
    { name: "GDELT_LIMIT", description: "Optional maximum document count from 1 to 250. Defaults to 25.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
