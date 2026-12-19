import { describe, it, expect, vi } from "vitest";
import {
  buildTelegramMessage,
  detectFeedHealthWarnings,
  isQuietHoursBangkok,
  sendTelegramMessage,
} from "../scripts/notify-telegram";
import { selectNewsToSummarize } from "../scripts/fetch-news";
import type { NewsArticleData, SyncStatusData } from "../src/types";

describe("Pipeline Reliability: Telegram Quiet Hours & Retries", () => {
  it("detects Bangkok quiet hours (21:00–05:59 ICT) accurately", () => {
    // 21:00 ICT = 14:00 UTC
    expect(isQuietHoursBangkok(new Date("2026-12-18T14:00:00.000Z"))).toBe(true);
    // 23:30 ICT = 16:30 UTC
    expect(isQuietHoursBangkok(new Date("2026-12-18T16:30:00.000Z"))).toBe(true);
    // 00:00 ICT = 17:00 UTC
    expect(isQuietHoursBangkok(new Date("2026-12-18T17:00:00.000Z"))).toBe(true);
    // 05:59 ICT = 22:59 UTC
    expect(isQuietHoursBangkok(new Date("2026-12-18T22:59:00.000Z"))).toBe(true);

    // 06:00 ICT = 23:00 UTC
    expect(isQuietHoursBangkok(new Date("2026-12-18T23:00:00.000Z"))).toBe(false);
    // 08:00 ICT = 01:00 UTC
    expect(isQuietHoursBangkok(new Date("2026-12-19T01:00:00.000Z"))).toBe(false);
    // 20:59 ICT = 13:59 UTC
    expect(isQuietHoursBangkok(new Date("2026-12-18T13:59:00.000Z"))).toBe(false);
  });

  it("retries transient network failures (ETIMEDOUT) and sends disable_notification during quiet hours", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("fetch failed (ETIMEDOUT)"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 })
      );

    const ok = await sendTelegramMessage("<b>Hello</b>", {
      silent: true,
      maxAttempts: 3,
      delayMs: 0,
      fetchImpl: fetchMock,
      botToken: "test-token",
      chatId: "12345",
    });

    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(body.disable_notification).toBe(true);
    expect(body.chat_id).toBe("12345");
  });

  it("returns false without throwing after exhausting retries", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("ETIMEDOUT"));

    const ok = await sendTelegramMessage("<b>Hello</b>", {
      maxAttempts: 3,
      delayMs: 0,
      fetchImpl: fetchMock,
      botToken: "test-token",
      chatId: "12345",
    });

    expect(ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("detects stale or empty feeds and renders health warnings in Telegram digest", () => {
    const syncDate = new Date("2026-12-19T01:00:00.000Z");
    const healthy = detectFeedHealthWarnings({
      syncDate,
      reposUpdatedAt: "2026-12-19T00:55:00.000Z",
      papersUpdatedAt: "2026-12-19T00:56:00.000Z",
      newsUpdatedAt: "2026-12-19T00:58:00.000Z",
      reposTodayCount: 12,
      papersTodayCount: 50,
      newsTotalCount: 45,
    });
    expect(healthy).toEqual([]);

    const warnings = detectFeedHealthWarnings({
      syncDate,
      reposUpdatedAt: "2026-12-09T05:56:05.000Z", // stale (10 days old)
      papersUpdatedAt: "2026-12-19T00:56:00.000Z",
      newsUpdatedAt: "2026-12-19T00:58:00.000Z",
      reposTodayCount: 12,
      papersTodayCount: 50,
      newsTotalCount: 0, // empty
    });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("GitHub Trending Repos");
    expect(warnings[1]).toContain("Google AI News");

    const dummyStatus: SyncStatusData = {
      last_sync_at: syncDate.toISOString(),
      last_sync_date_ict: "2026-12-19",
      new_counts: { repos: 0, papers: 5, news: 0, total: 5 },
      total_counts: { repos_today: 12, papers_today: 50, news_total: 0 },
      new_ids: { repos: [], papers: ["2612.00001"], news: [] },
      highlights: { top_paper: null, top_repo: null, top_news: null },
      telegram_sent_at: null,
      run_source: "github-actions",
    };

    const msg = buildTelegramMessage(dummyStatus, {
      siteUrl: "https://repo-radar-lyart.vercel.app",
      healthWarnings: warnings,
    });
    expect(msg).toContain("แจ้งเตือนสุขภาพระบบ");
    expect(msg).toContain("GitHub Trending Repos");
    expect(msg).toContain("Google AI News");
  });
});

describe("Pipeline Reliability: News Summarization Deduplication", () => {
  it("skips older RSS items evicted by the unified top-45 timeline while keeping brand-new and un-guided items", () => {
    const makeCached = (idx: number, iso: string, hasGuide = true): NewsArticleData => ({
      id: `cached-${idx}`,
      title: `Introducing Gemini Model Update ${idx}`,
      url: `https://blog.google/innovation-and-ai/models-and-research/gemini-${idx}/`,
      source: "Google AI",
      published_date: iso.slice(0, 10),
      published_at: iso,
      updated_at: iso,
      authors: [],
      rss_categories: ["Gemini models"],
      category: "Gemini & Models",
      thumbnail_url: null,
      reading_time_minutes: 4,
      hook_headline: "อัปเดตโมเดล Gemini ล่าสุด",
      short_teaser: "สรุปการอัปเดตจาก Google AI Blog สำหรับนักพัฒนา",
      tldr_takeaways: ["จุดที่ 1", "จุดที่ 2"],
      layman_story: ["ย่อหน้า 1", "ย่อหน้า 2"],
      impact_comparison: {
        before: "เดิม",
        after: "ใหม่",
        why_it_matters: "สำคัญ",
      },
      actionable_playbook: [
        { title: "a", role: "r", description: "d", example: "e" },
        { title: "b", role: "r", description: "d", example: "e" },
        { title: "c", role: "r", description: "d", example: "e" },
      ],
      key_highlights: { whats_new: ["w"], watchouts: ["x"] },
      reading_guide: hasGuide
        ? {
            pass1_triage: {
              core_idea: "c",
              prerequisite_level: "p",
              worth_deep_dive: "w",
              context_lineage: "l",
            },
            glossary: [],
            how_it_works: [],
            hard_evidence: [],
            pass3_hands_on: {
              prerequisites: [],
              try_it_steps: [],
              next_to_learn: [],
            },
          }
        : undefined,
    });

    const cachedByUrl = new Map<string, NewsArticleData>();
    for (let i = 1; i <= 45; i++) {
      const day = String(Math.max(1, 18 - Math.floor((i - 1) / 3))).padStart(2, "0");
      const hour = String(23 - (i % 12)).padStart(2, "0");
      const art = makeCached(i, `2026-12-${day}T${hour}:00:00.000Z`, i !== 2);
      cachedByUrl.set(art.url, art);
    }

    const rssItems = [
      // Brand new article (Dec 19) -> MUST be summarized
      {
        id: "new-1",
        title: "Introducing Gemini Helium",
        url: "https://blog.google/innovation-and-ai/models-and-research/gemini-new-1/",
        description: "New model",
        published_at: "2026-12-19T01:00:00.000Z",
        published_date: "2026-12-19",
        rss_categories: ["Gemini models"],
        thumbnail_url: null,
        authors: [],
      },
      // Existing top-45 article missing reading_guide (i = 2) -> MUST be summarized
      {
        id: "cached-2",
        title: "Introducing Gemini Model Update 2",
        url: "https://blog.google/innovation-and-ai/models-and-research/gemini-2/",
        description: "Existing missing guide",
        published_at: "2026-12-18T21:00:00.000Z",
        published_date: "2026-12-18",
        rss_categories: ["Gemini models"],
        thumbnail_url: null,
        authors: [],
      },
      // Old evicted RSS article (Nov 20) -> MUST be skipped
      {
        id: "old-nov-20",
        title: "Older Google Blog Announcement",
        url: "https://blog.google/innovation-and-ai/models-and-research/old-nov-20/",
        description: "Older than top 45",
        published_at: "2026-11-20T10:00:00.000Z",
        published_date: "2026-11-20",
        rss_categories: ["Gemini models"],
        thumbnail_url: null,
        authors: [],
      },
    ];

    const selected = selectNewsToSummarize(rssItems, cachedByUrl, 45, 24);
    expect(selected.map((i) => i.id)).toEqual(["new-1", "cached-2"]);
  });
});
