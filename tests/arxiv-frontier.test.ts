import { describe, it, expect } from "vitest";
import {
  normalizeArxivId,
  extractGithubUrlFromText,
  parseArxivAtomFeed,
  scoreArxivFrontierPaper,
  curateArxivFrontierPapers,
  type ArxivRawPaper,
} from "../scripts/lib/arxiv-frontier";
import { PAPER_CATEGORIES, PaperSchema } from "../src/types";

describe("arXiv AIoT, IoT & Frontier Tech Fetcher", () => {
  it("normalizes arXiv IDs and strips version suffixes", () => {
    expect(normalizeArxivId("http://arxiv.org/abs/2612.12345v2")).toBe("2612.12345");
    expect(normalizeArxivId("https://arxiv.org/abs/2612.00123v1")).toBe("2612.00123");
    expect(normalizeArxivId("2612.99999v3")).toBe("2612.99999");
  });

  it("extracts GitHub repository URLs cleanly from abstracts and comments", () => {
    expect(
      extractGithubUrlFromText(
        "Code is available at https://github.com/aiot-lab/edge-tinyml. Thanks!"
      )
    ).toBe("https://github.com/aiot-lab/edge-tinyml");
    expect(extractGithubUrlFromText("No repository link here.")).toBeUndefined();
  });

  it("parses arXiv Atom XML entries into structured papers", () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
        <entry>
          <id>http://arxiv.org/abs/2612.54321v1</id>
          <published>2026-12-12T10:00:00Z</published>
          <title>Ultra-Low-Power AIoT Anomaly Detection on ESP32 Microcontrollers</title>
          <summary>We present an AIoT &amp; TinyML framework for industrial sensor networks.</summary>
          <author><name>Somchai Dev</name></author>
          <author><name>Jane Researcher</name></author>
          <arxiv:comment>Code: https://github.com/aiot-lab/esp32-aiot</arxiv:comment>
          <category term="cs.NI" />
          <category term="cs.AR" />
        </entry>
      </feed>`;

    const parsed = parseArxivAtomFeed(sampleXml, "aiot_iot");
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      id: "2612.54321",
      title: "Ultra-Low-Power AIoT Anomaly Detection on ESP32 Microcontrollers",
      authors: ["Somchai Dev", "Jane Researcher"],
      githubRepo: "https://github.com/aiot-lab/esp32-aiot",
      categories: ["cs.NI", "cs.AR"],
      topicBucket: "aiot_iot",
    });
  });

  it("curates, deduplicates against existing IDs, and balances AIoT + Edge + Frontier buckets", () => {
    const makePaper = (
      id: string,
      title: string,
      bucket: ArxivRawPaper["topicBucket"],
      githubRepo?: string
    ): ArxivRawPaper => ({
      id,
      title,
      summary: `Research paper on ${title} for next-generation real-time low-power systems.`,
      publishedAt: "2026-12-12T00:00:00Z",
      authors: ["Author A"],
      categories: ["cs.NI"],
      githubRepo,
      topicBucket: bucket,
    });

    const candidates: ArxivRawPaper[] = [
      makePaper("2612.00001", "AIoT Smart Sensor Network", "aiot_iot", "https://github.com/a/b"),
      makePaper("2612.00002", "IoT Industrial Anomaly Detection", "aiot_iot"),
      makePaper("2612.00003", "Internet of Things Mesh Routing", "aiot_iot"),
      makePaper("2612.00004", "IIoT Predictive Maintenance", "aiot_iot"),
      makePaper("2612.00005", "IoT Security Protocol", "aiot_iot"),
      makePaper("2612.00006", "TinyML Speech on Microcontroller", "edge_tinyml", "https://github.com/c/d"),
      makePaper("2612.00007", "Edge AI Wearable IMU Fusion", "edge_tinyml"),
      makePaper("2612.00008", "6G Integrated Sensing and Communication", "frontier_hw"),
      makePaper("2612.00009", "Neuromorphic Photonic Chip for Robotics", "frontier_hw"),
      makePaper("2612.00010", "Brain-Computer Interface Decoding", "frontier_hw"),
    ];

    // Existing HF/cached paper should be excluded
    const existingIds = new Set(["2612.00002"]);
    const curated = curateArxivFrontierPapers(candidates, existingIds, 8);

    expect(curated).toHaveLength(8);
    expect(curated.some((p) => p.id === "2612.00002")).toBe(false);
    // Ensure representation across all 3 buckets
    const buckets = new Set(curated.map((p) => p.topicBucket));
    expect(buckets.has("aiot_iot")).toBe(true);
    expect(buckets.has("edge_tinyml")).toBe(true);
    expect(buckets.has("frontier_hw")).toBe(true);
    // Paper with AIoT title + GitHub repo should score highest
    expect(scoreArxivFrontierPaper(candidates[0])).toBeGreaterThan(
      scoreArxivFrontierPaper(candidates[4])
    );
  });

  it("includes AIoT, IoT & Frontier Tech in PAPER_CATEGORIES and validates arxiv_frontier source in PaperSchema", () => {
    expect(PAPER_CATEGORIES).toContain("AIoT, IoT & Frontier Tech");

    const parsed = PaperSchema.safeParse({
      id: "2612.54321",
      title: "Ultra-Low-Power AIoT Anomaly Detection on ESP32",
      authors: ["Somchai Dev"],
      organization: null,
      source: "arxiv_frontier",
      upvotes: 0,
      num_comments: 0,
      published_date: "2026-12-12",
      updated_at: "2026-12-12T10:00:00.000Z",
      arxiv_url: "https://arxiv.org/abs/2612.54321",
      pdf_url: "https://arxiv.org/pdf/2612.54321",
      hf_url: "https://huggingface.co/papers/2612.54321",
      github_url: "https://github.com/aiot-lab/esp32-aiot",
      github_stars: null,
      project_url: null,
      thumbnail_url: "https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2612.54321.png",
      media_urls: [],
      category: "AIoT, IoT & Frontier Tech",
      reading_time_minutes: 5,
      hook_headline: "ตรวจจับความผิดปกติบน ESP32 ด้วย AIoT กินไฟต่ำมาก",
      short_teaser: "งานวิจัยสาย AIoT & Frontier Tech จาก arXiv สำหรับระบบเซนเซอร์อุตสาหกรรม",
      tldr_takeaways: ["รันบน MCU ได้โดยตรง", "ลดการใช้พลังงานได้ 40%"],
      layman_story: ["ย่อหน้า 1", "ย่อหน้า 2", "ย่อหน้า 3"],
      impact_comparison: {
        before: "ต้องส่งข้อมูลขึ้น Cloud ตลอดเวลา",
        after: "ประมวลผลบน ESP32 ได้ทันทีแบบ Real-time",
        why_it_matters: "ลด Latency และค่า Bandwidth ของระบบ IoT",
      },
      use_cases: [
        {
          title: "โรงงานอัจฉริยะ (IIoT)",
          role: "AIoT Engineer",
          description: "ตรวจจับการสั่นสะเทือนผิดปกติของมอเตอร์",
          example: "ติดเซนเซอร์บนสายพานการผลิต",
        },
      ],
      community_pulse: {
        summary: "งานวิจัยคัดพิเศษสาย AIoT / IoT จาก arXiv",
        praises: ["มีโค้ดเปิดบน GitHub"],
        critiques: ["ต้องทดสอบเพิ่มในสภาพแวดล้อมจริง"],
        hype_score: 7.8,
      },
    });
    expect(parsed.success).toBe(true);
  });
});
