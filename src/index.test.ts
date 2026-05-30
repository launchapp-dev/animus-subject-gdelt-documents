import { describe, expect, it } from "vitest";
import {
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
} from "./index";

const config = {
  apiUrl: "https://api.gdeltproject.org/api/v2/doc/doc",
  query: "climate change",
  timespan: "1day",
  sort: "datedesc",
  limit: 25,
};

const article = {
  url: "https://example.test/story/climate",
  url_mobile: "https://m.example.test/story/climate",
  title: "Climate story",
  seendate: "20260530T051500Z",
  socialimage: "https://example.test/image.jpg",
  domain: "example.test",
  language: "English",
  sourcecountry: "United States",
};

describe("GDELT document helpers", () => {
  it("builds ids", () => {
    const hash = articleHash(article);
    expect(articleUrl(article)).toBe("https://example.test/story/climate");
    expect(documentSubjectId(article)).toBe(`gdelt.document:${hash}`);
    expect(parseDocumentSubjectId(`gdelt.document:${hash}`)).toBe(hash);
    expect(() => parseDocumentSubjectId("gdelt.document:not-valid")).toThrow(/expected id/);
  });

  it("maps articles to subjects", () => {
    const subject = subjectFromArticle(config, article, "2026-05-30T05:45:00Z");
    expect(subject.id).toBe(`gdelt.document:${articleHash(article)}`);
    expect(subject.kind).toBe("gdelt.document");
    expect(subject.title).toBe("Climate story");
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("language:english");
    expect(subject.assignee).toBe("example.test");
    expect(subject.priority).toBe(2);
    expect(subject.url).toBe("https://example.test/story/climate");
    expect(subject.created_at).toBe("2026-05-30T05:15:00Z");
    expect(subject.custom?.url_hash).toBe(articleHash(article));
  });

  it("extracts article fields", () => {
    expect(toIsoFromGdelt("20260530T051500Z")).toBe("2026-05-30T05:15:00Z");
    expect(toIsoFromGdelt("bad")).toBeUndefined();
    expect(titleFromArticle(article)).toBe("Climate story");
    expect(descriptionFromArticle(config, article)).toBe("example.test | United States | English | 2026-05-30T05:15:00Z | query:climate change");
    expect(nativeStatus(article)).toBe("language:english");
    expect(statusFromArticle(article)).toBe("done");
    expect(priorityFromArticle({ ...article, socialimage: "" })).toBe(3);
  });

  it("labels and filters articles", () => {
    expect(labelsFromArticle(article)).toEqual([
      "gdelt",
      "gdelt-doc-2",
      "article",
      "language:english",
      "domain:example-test",
      "source-country:united-states",
      "has-image",
    ]);
    expect(matchesConfiguredFilters({ ...config, localQuery: "climate" }, article)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localQuery: "does-not-match" }, article)).toBe(false);
    expect(matchesFilters(config, article, { labels_all: ["gdelt", "language:english"] })).toBe(true);
  });

  it("normalizes API responses", () => {
    expect(articlesFromResponse({ articles: [article] })).toEqual([article]);
    expect(articlesFromResponse({})).toEqual([]);
  });
});
