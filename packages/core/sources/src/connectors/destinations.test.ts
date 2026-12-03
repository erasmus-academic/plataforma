import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractDocument } from "../extraction/extractor.ts";
import { buildSyntheticPdf } from "../extraction/test-pdf.ts";
import { politeHttpRequest } from "../http-polite.ts";
import { computeFingerprints } from "../normalizer.ts";
import { HostRateLimiter } from "../rate-limiter.ts";
import { RobotsCache } from "../robots.ts";
import {
  assertSafeFetchTarget,
  BlockedFetchHostError,
  isHostBlocked,
} from "../url-safety.ts";
import { mergeBlockedHosts } from "./configurable.ts";
import {
  AGH_CONNECTOR_ID,
  aghExtractionProfile,
  BERGEN_MIN_INTERVAL_SECONDS,
  bergenExtractionProfile,
  brnoFitExtractionProfile,
  buildBergenCourseUrl,
  buildBrnoFitListingUrl,
  decodeSitemapBytes,
  hasPazmanyLanguageUncertainty,
  JONKOPING_CREDIT_SYSTEM,
  jonkopingExtractionProfile,
  LODZ_CONNECTOR_ID,
  lodzExtractionProfile,
  PAZMANY_PII_DIRECTORY_PAGES,
  POLIMI_BLOCKED_HOSTS,
  POLIMI_CREDIT_SYSTEM,
  parseBergenListingHtml,
  parseBrnoFitListingHtml,
  parseJonkopingEditionHtml,
  parseJonkopingSitemapXml,
  parsePazmanyLandingHtml,
  parsePolimiManifestoHtml,
  parseSylabusPlPlanHtml,
  parseTuDresdenErasmusListPdf,
  parseTuDresdenIncomingHtml,
  pazmanyExtractionProfile,
  polimiExtractionProfile,
  polimiHtmlNormalizer,
  tuDresdenExtractionProfile,
} from "./destinations/index.ts";

const utf8 = (s: string) => new TextEncoder().encode(s);

function allExtractedText(
  result: Awaited<ReturnType<typeof extractDocument>>,
): string {
  return JSON.stringify({
    fields: result.fields,
    fragments: result.fragments.map((f) => f.text),
    sections: result.document.sections.map(
      (s) => `${s.heading ?? ""} ${s.text}`,
    ),
  });
}

describe("blockedHosts fail-closed enforcement (FU-09 / url-safety)", () => {
  it("matches exact hostnames, subdomains, trailing dots and mixed case", () => {
    expect(isHostBlocked("www4.ceda.polimi.it", POLIMI_BLOCKED_HOSTS)).toBe(
      true,
    );
    expect(
      isHostBlocked(
        "https://WWW4.CEDA.POLIMI.IT./legacy",
        POLIMI_BLOCKED_HOSTS,
      ),
    ).toBe(true);
    expect(isHostBlocked("sub.www4.ceda.polimi.it", POLIMI_BLOCKED_HOSTS)).toBe(
      true,
    );
    expect(
      isHostBlocked("onlineservices.polimi.it", POLIMI_BLOCKED_HOSTS),
    ).toBe(false);
    expect(isHostBlocked("aunicalogin.polimi.it", POLIMI_BLOCKED_HOSTS)).toBe(
      false,
    );
  });

  it("rejects blocked hosts even when allowPrivateAddresses is true", async () => {
    await expect(
      assertSafeFetchTarget(
        new URL("https://www4.ceda.polimi.it/manifesti/legacy"),
        {
          allowPrivateAddresses: true,
          blockedHosts: POLIMI_BLOCKED_HOSTS,
        },
      ),
    ).rejects.toBeInstanceOf(BlockedFetchHostError);
  });

  it("blocks direct requests AND redirects to www4.ceda.polimi.it without ever contacting it", async () => {
    const contactedUrls: string[] = [];
    let clock = 1_000_000;
    const now = () => clock;
    const sleep = async (ms: number) => {
      clock += ms;
    };

    const fakeFetch = async (
      input: string | URL | Request,
    ): Promise<Response> => {
      const url = typeof input === "string" ? input : input.toString();
      contactedUrls.push(url);
      if (url.endsWith("/robots.txt")) {
        return new Response("User-agent: *\nCrawl-delay: 5\n", {
          status: 200,
          headers: { "content-type": "text/plain" },
        });
      }
      if (url.includes("/redirect-to-legacy")) {
        return new Response(null, {
          status: 302,
          headers: {
            location: "https://www4.ceda.polimi.it/schedaincarico/old.do",
          },
        });
      }
      return new Response("ok", { status: 200 });
    };

    // 1. Direct blocked target -> zero network calls.
    const direct = await politeHttpRequest({
      url: "https://www4.ceda.polimi.it/manifesti/old.do",
      blockedHosts: POLIMI_BLOCKED_HOSTS,
      allowPrivateAddresses: true,
      fetchFn: fakeFetch,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: new HostRateLimiter({ now, sleep }),
      now,
      sleep,
    });
    expect(direct).toEqual({
      outcome: "failed",
      httpStatus: null,
      errorCode: "BLOCKED_HOST",
    });
    expect(contactedUrls).toEqual([]);

    // 2. Redirect to blocked host -> aborts before contacting www4.ceda.polimi.it.
    const redirected = await politeHttpRequest({
      url: "https://onlineservices.polimi.it/redirect-to-legacy",
      blockedHosts: POLIMI_BLOCKED_HOSTS,
      allowPrivateAddresses: true,
      fetchFn: fakeFetch,
      robotsCache: new RobotsCache({ now }),
      rateLimiter: new HostRateLimiter({ now, sleep }),
      now,
      sleep,
    });
    expect(redirected).toEqual({
      outcome: "failed",
      httpStatus: null,
      errorCode: "BLOCKED_HOST",
    });
    expect(contactedUrls.some((u) => u.includes("www4.ceda.polimi.it"))).toBe(
      false,
    );
  });

  it("merges blockedHosts immutably without letting callers remove connector rules", () => {
    const merged = mergeBlockedHosts(POLIMI_BLOCKED_HOSTS, [
      "extra.blocked.example",
      "WWW4.CEDA.POLIMI.IT",
    ]);
    expect(merged).toEqual(["www4.ceda.polimi.it", "extra.blocked.example"]);
  });
});

describe("FU-03 · Brno FIT connector (brno-fit-html)", () => {
  it("parses listing HTML and strips guarantor, coordinator, lecturer, instructor, person URLs and entire Schedule table", async () => {
    expect(
      buildBrnoFitListingUrl({
        year: "2026-27",
        type: "Bc",
        englishOnly: true,
      }),
    ).toBe("https://www.fit.vut.cz/study/courses/.en?year=2026&type=Bc&eng=1");

    const listing = parseBrnoFitListingHtml(`
      <table>
        <tr><th>Code</th><th>Title</th><th>Semester</th><th>Credits</th></tr>
        <tr>
          <td>IALe</td>
          <td><a href="/study/course/268338/.en">Algorithms</a></td>
          <td>Winter</td>
          <td>5</td>
        </tr>
      </table>
    `);
    expect(listing).toEqual([
      {
        code: "IALe",
        title: "Algorithms",
        semester: "Winter",
        credits: "5",
        guideUrl: "https://www.fit.vut.cz/study/course/268338/.en",
      },
    ]);

    const html = `<!doctype html><html><body><main>
      <h1>Algorithms</h1>
      <table>
        <tr><th>Abbreviation</th><td>IALe</td></tr>
        <tr><th>Credits</th><td>5 credits</td></tr>
        <tr><th>Semester</th><td>Winter</td></tr>
        <tr><th>Language of instruction</th><td>English</td></tr>
        <tr><th>Course Guarantor</th><td><a href="https://www.fit.vut.cz/person/12345/.en">Prof. Ficticio Guarantor</a></td></tr>
        <tr><th>Course Coordinator</th><td>Dr. Ficticio Coordinator</td></tr>
        <tr><th>Lecturer</th><td>Ing. Ficticio Lecturer</td></tr>
        <tr><th>Instructor</th><td>Mgr. Ficticio Instructor</td></tr>
      </table>
      <h2>Learning objectives</h2>
      <p>Design and analyze deterministic algorithms and abstract data types.</p>
      <h2>Syllabus</h2>
      <p>Linked lists, trees, hash tables, sorting and graph traversal.</p>
      <h2>Schedule</h2>
      <table class="schedule">
        <tr><th>Day</th><th>Room</th><th>Info</th></tr>
        <tr><td>Mon</td><td>D105</td><td>SurnameHiddenNovak</td></tr>
      </table>
    </main></body></html>`;

    const extracted = await extractDocument(
      { bytes: utf8(html), contentType: "text/html; charset=utf-8" },
      brnoFitExtractionProfile,
    );

    expect(extracted.qualityReport.needsReview).toBe(false);
    expect(extracted.fields.code).toBe("IALe");
    expect(extracted.fields.title).toBe("Algorithms");
    expect(extracted.fields.credits).toEqual({
      value: "5",
      system: "ECTS",
      raw: "5 credits",
    });
    expect(extracted.fields.period).toBe("Winter");
    expect(extracted.fields.languages).toEqual(["English"]);
    expect(extracted.fields.learningOutcomes).toContain("abstract data types");
    expect(extracted.fields.contents).toContain("hash tables");
    expect(extracted.pii.totalRemoved).toBeGreaterThanOrEqual(5);

    const serialized = allExtractedText(extracted);
    expect(serialized).not.toContain("Guarantor");
    expect(serialized).not.toContain("Coordinator");
    expect(serialized).not.toContain("Lecturer");
    expect(serialized).not.toContain("Instructor");
    expect(serialized).not.toContain("SurnameHiddenNovak");
    expect(serialized).not.toContain("/person/12345");
  });

  it("parses live Brno FIT single-letter semester tokens (W/S) without confusing completion codes (Cr/Ex) with course abbreviations", async () => {
    const liveListing = parseBrnoFitListingHtml(`
      <table>
        <tr>
          <td><a href="/study/course/302516/.en">Database Systems (in English)</a></td>
          <td>IDSe</td>
          <td>S</td>
          <td>5</td>
          <td>Cr+Ex</td>
          <td>UIFS</td>
        </tr>
        <tr>
          <td><a href="/study/course/302454/.en">Information System Security</a></td>
          <td>BIS</td>
          <td>W</td>
          <td>5</td>
          <td>Cr</td>
          <td>UITS</td>
        </tr>
      </table>
    `);
    expect(liveListing).toEqual([
      {
        code: "IDSe",
        title: "Database Systems (in English)",
        semester: "S",
        credits: "5",
        guideUrl: "https://www.fit.vut.cz/study/course/302516/.en",
      },
      {
        code: "BIS",
        title: "Information System Security",
        semester: "W",
        credits: "5",
        guideUrl: "https://www.fit.vut.cz/study/course/302454/.en",
      },
    ]);

    const lectureHtml = `<!doctype html><html><body><main>
      <h1>Database Systems (in English)</h1>
      <table>
        <tr><th>Abbreviation</th><td>IDSe</td></tr>
        <tr><th>Credits</th><td>5</td></tr>
        <tr><th>Time span</th><td>Summer</td></tr>
        <tr><th>Language of instruction</th><td>English</td></tr>
      </table>
      <h2>Objectives</h2>
      <p>Design conceptual and relational database schemas.</p>
      <h2>Content of lectures</h2>
      <p>ER modeling, relational algebra, normalization and SQL.</p>
    </main></body></html>`;

    const extracted = await extractDocument(
      { bytes: utf8(lectureHtml), contentType: "text/html; charset=utf-8" },
      brnoFitExtractionProfile,
    );
    expect(extracted.fields.learningOutcomes).toContain("conceptual");
    expect(extracted.fields.contents).toContain("normalization");
  });
});

describe("FU-04 · Jönköping JTH connector (jonkoping-syllabus-html)", () => {
  it("parses gzipped sitemaps, strips responsible/examiner from ju.se editions, and extracts exact hp credits", async () => {
    const urlsetXml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset>
        <url><loc>https://ju.se/en/about-us</loc></url>
        <url><loc>https://ju.se/en/education/programme-courses/data-science-autumn-2026</loc></url>
        <url><loc>https://ju.se/en/education/courses/ml-2026</loc></url>
      </urlset>`;
    const gzBytes = gzipSync(Buffer.from(urlsetXml, "utf8"));
    const decoded = decodeSitemapBytes(gzBytes);
    const parsedMap = parseJonkopingSitemapXml(decoded);
    expect(parsedMap).toEqual({
      kind: "urlset",
      urls: [
        "https://ju.se/en/education/programme-courses/data-science-autumn-2026",
        "https://ju.se/en/education/courses/ml-2026",
      ],
    });

    const editionHtml = `<html><body>
      <dl>
        <dt>School</dt><dd>School of Engineering</dd>
        <dt>Level</dt><dd>First cycle</dd>
        <dt>Period</dt><dd>Autumn 2026</dd>
        <dt>Application code</dt><dd>JU-4209</dd>
      </dl>
      <a href="https://syllabus.ju.se/Syllabus/CourseOccasion/65f264a5-3a0f-11f0-b454-10049b20482b?lang=sv">Syllabus</a>
      <section class="course-responsible">
        <h3>Course responsible / Examiner</h3>
        <p>Prof. Hidden Examiner, hidden.examiner@ju.test, +46 36 10 10 10</p>
      </section>
    </body></html>`;
    const edition = parseJonkopingEditionHtml(
      editionHtml,
      "https://ju.se/en/education/programme-courses/data-science-autumn-2026",
    );
    expect(edition).toEqual({
      editionUrl:
        "https://ju.se/en/education/programme-courses/data-science-autumn-2026",
      syllabusUrl:
        "https://syllabus.ju.se/Syllabus/CourseOccasion/65f264a5-3a0f-11f0-b454-10049b20482b?lang=en",
      occasionUuid: "65f264a5-3a0f-11f0-b454-10049b20482b",
      school: "School of Engineering",
      level: "First cycle",
      period: "Autumn 2026",
      applicationCode: "JU-4209",
      droppedPiiBlocks: 1,
    });
    expect(JSON.stringify(edition)).not.toContain("Hidden Examiner");

    const syllabusHtml = `<!doctype html><html><head>
      <meta charset="iso-8859-1" />
    </head><body><main>
      <h1>Data Science</h1>
      <dl>
        <dt>Course Code</dt><dd>TDSR22</dd>
        <dt>Credits</dt><dd>7.5 credits</dd>
        <dt>Valid From</dt><dd>Autumn 2026</dd>
      </dl>
      <h2>Intended Learning Outcomes (ILO)</h2>
      <p>Demonstrate knowledge of exploratory data analysis and statistical modelling.</p>
      <h2>Content</h2>
      <p>Data cleaning, visualization, regression and reproducible workflows.</p>
      <h2>Type of instruction</h2>
      <p>Lectures and labs. Language of instruction is in English.</p>
    </main></body></html>`;

    const extracted = await extractDocument(
      { bytes: utf8(syllabusHtml), contentType: "text/html; charset=utf-8" },
      jonkopingExtractionProfile,
    );
    expect(extracted.qualityReport.needsReview).toBe(false);
    expect(extracted.fields.code).toBe("TDSR22");
    expect(extracted.fields.credits).toEqual({
      value: "7.5",
      system: JONKOPING_CREDIT_SYSTEM,
      raw: "7.5 credits",
    });
    expect(extracted.fields.languages).toEqual(["English"]);
    expect(extracted.fields.learningOutcomes).toContain("exploratory data");
    expect(extracted.fields.contents).toContain("reproducible workflows");
  });
});

describe("FU-05 · University of Bergen connector (bergen-uib-html)", () => {
  it("enforces 10s interval floor, parses paginated listings and strips Coordinator/Contact blocks", async () => {
    expect(BERGEN_MIN_INTERVAL_SECONDS).toBe(10);
    expect(
      buildBergenCourseUrl({ courseCode: "INF214", startSemester: "2026H" }),
    ).toBe("https://www.uib.no/en/studies/courses/inf214?start_semester=2026H");

    const parsed = parseBergenListingHtml(
      `<ul>
        <li><a href="/en/studies/courses/inf214">INF214 Concurrent Programming</a></li>
      </ul>
      <a rel="next" href="/en/studies/courses?subject=2&page=1">Next</a>`,
      { startSemester: "2026H" },
    );
    expect(parsed.hasNextPage).toBe(true);
    expect(parsed.guides).toEqual([
      {
        code: "INF214",
        title: "Concurrent Programming",
        guideUrl:
          "https://www.uib.no/en/studies/courses/inf214?start_semester=2026H",
      },
    ]);

    const html = `<html><body><main>
      <h1>Concurrent Programming</h1>
      <dl>
        <dt>Course code</dt><dd>INF214</dd>
        <dt>ECTS credits</dt><dd>10</dd>
        <dt>Semester of Instruction</dt><dd>Autumn</dd>
        <dt>Teaching language</dt><dd>English</dd>
      </dl>
      <h2>Objectives and Content</h2>
      <p>Processes, threads, locks, semaphores and actor-based concurrency.</p>
      <h2>Learning Outcomes</h2>
      <p>Reason about safety and liveness properties in concurrent programs.</p>
      <h2>Course Coordinator</h2>
      <p>Prof. Hidden Bergen Coordinator</p>
      <h2>Contact information</h2>
      <p>hidden.bergen@uib.test</p>
    </main></body></html>`;

    const extracted = await extractDocument(
      { bytes: utf8(html), contentType: "text/html; charset=utf-8" },
      bergenExtractionProfile,
    );
    expect(extracted.qualityReport.needsReview).toBe(false);
    expect(extracted.fields.code).toBe("INF214");
    expect(extracted.fields.credits).toEqual({
      value: "10",
      system: "ECTS",
      raw: "10",
    });
    expect(extracted.fields.languages).toEqual(["English"]);

    const serialized = allExtractedText(extracted);
    expect(serialized).not.toContain("Hidden Bergen Coordinator");
    expect(serialized).not.toContain("hidden.bergen@uib.test");
  });
});

describe("FU-06 · Pázmány ITK connector (pazmany-itk-pdf)", () => {
  it("drops Author, pages 11-12 and LECTURER; flags 1-4 credit range and NA. description as needsReview; never assumes English", async () => {
    expect(PAZMANY_PII_DIRECTORY_PAGES).toEqual([11, 12]);

    const catalogs = parsePazmanyLandingHtml(
      `<a href="/storage/tinymce/uploads/Course-Catalogue-2026-2027_final.pdf">Course Catalogue 2026-2027</a>`,
    );
    expect(catalogs).toEqual([
      {
        title: "Course Catalogue 2026-2027",
        catalogPdfUrl:
          "https://itk.ppke.hu/storage/tinymce/uploads/Course-Catalogue-2026-2027_final.pdf",
      },
    ]);

    expect(
      hasPazmanyLanguageUncertainty({
        title: "Algorithms (Algoritmusok és adatszerkezetek)",
        recommendedLevel: "BSC / MSC",
        explicitLanguages: [],
      }),
    ).toBe(true);
    expect(
      hasPazmanyLanguageUncertainty({
        title: "Machine Learning",
        recommendedLevel: "MSC",
        explicitLanguages: ["English"],
      }),
    ).toBe(false);

    // 1. Clean course card with 12 pages where pages 11-12 contain coordinators directory.
    const fillerPages = Array.from({ length: 9 }, (_, i) => [
      `Catalogue overview page ${i + 2}`,
    ]);
    const pdfClean = buildSyntheticPdf({
      author: "Hidden Word365 Author",
      pages: [
        [
          "SUBJECT NAME: Neural Networks",
          "SUBJECT CODE: P-ITSZT-0017",
          "SEMESTER: AUTUMN",
          "ECTS CREDIT VALUE: 4",
          "LECTURER: Dr. Hidden Pazmany Lecturer",
          "COURSE DESCRIPTION",
          "Backpropagation, convolutional architectures and regularization methods.",
        ],
        ...fillerPages,
        [
          "COORDINATORS AND TUITION FEES",
          "Coordinator: Hidden Coordinator One, coord1@itk.test",
        ],
        [
          "COORDINATORS AND TUITION FEES",
          "Coordinator: Hidden Coordinator Two, coord2@itk.test",
        ],
      ],
    });

    const cleanRes = await extractDocument(
      { bytes: pdfClean },
      pazmanyExtractionProfile,
    );
    expect(cleanRes.qualityReport.needsReview).toBe(false);
    expect(cleanRes.fields.code).toBe("P-ITSZT-0017");
    expect(cleanRes.fields.credits).toEqual({
      value: "4",
      system: "ECTS",
      raw: "4",
    });
    // Never assume English when no explicit language field is present.
    expect(cleanRes.fields.languages).toEqual([]);
    expect(cleanRes.pii.breakdown.metadata).toBe(1);
    expect(cleanRes.pii.breakdown.sections).toBeGreaterThanOrEqual(2);
    expect(cleanRes.pii.breakdown.inlineZones).toBeGreaterThanOrEqual(1);

    const cleanSerialized = allExtractedText(cleanRes);
    expect(cleanSerialized).not.toContain("Hidden Word365 Author");
    expect(cleanSerialized).not.toContain("Hidden Pazmany Lecturer");
    expect(cleanSerialized).not.toContain("Hidden Coordinator One");
    expect(cleanSerialized).not.toContain("Hidden Coordinator Two");
    expect(cleanSerialized).not.toContain("coord1@itk.test");

    // 2. Credit range `1-4 CREDITS` + description `NA.` -> must pass to `needsReview`.
    const pdfDoubtful = buildSyntheticPdf({
      pages: [
        [
          "SUBJECT NAME: Research Seminar (Kutatási szeminárium)",
          "SUBJECT CODE: P-ITSZT-0099",
          "SEMESTER: SPRING",
          "ECTS CREDIT VALUE: 1-4 CREDITS",
          "LECTURER: Dr. Hidden Seminar Lead",
          "COURSE DESCRIPTION: NA.",
        ],
      ],
    });

    const doubtfulRes = await extractDocument(
      { bytes: pdfDoubtful },
      pazmanyExtractionProfile,
    );
    expect(doubtfulRes.qualityReport.needsReview).toBe(true);
    expect(doubtfulRes.fields.credits).toBeNull();
    expect(doubtfulRes.fields.contents).toBeNull();
    expect(doubtfulRes.qualityReport.doubtfulFields).toEqual(
      expect.arrayContaining([
        { field: "credits", reason: "credit_range" },
        { field: "contents", reason: "placeholder" },
      ]),
    );
    expect(allExtractedText(doubtfulRes)).not.toContain("Hidden Seminar Lead");
  });
});

describe("FU-07 & FU-10 · Shared Polish syllabus connector (AGH & Lodz)", () => {
  it("parses data-syllabus-id plans and strips coordinator/lecturer/instructor across both AGH and Lodz", async () => {
    const planHtml = `<table>
      <tr>
        <td>ECSCS.Ii1.07037.22</td>
        <td>Distributed Systems</td>
        <td>5</td>
        <td><button data-syllabus-id="2eef9d42-1111-2222-3333-444444444444">Syllabus</button></td>
      </tr>
    </table>`;
    const discovered = parseSylabusPlPlanHtml(planHtml, {
      baseUrl: "https://sylabusy.agh.edu.pl",
    });
    expect(discovered).toEqual([
      {
        syllabusId: "2eef9d42-1111-2222-3333-444444444444",
        code: "ECSCS.Ii1.07037.22",
        title: "Distributed Systems",
        credits: "5",
        guideUrl:
          "https://sylabusy.agh.edu.pl/en/document/2eef9d42-1111-2222-3333-444444444444.html",
      },
    ]);

    const aghHtml = `<html><body><main>
      <h1>Distributed Systems</h1>
      <table>
        <tr><td>Course code</td><td>ECSCS.Ii1.07037.22</td></tr>
        <tr><td>Number of ECTS credits</td><td>5</td></tr>
        <tr><td>Period</td><td>Semester 1</td></tr>
        <tr><td>Lecture languages</td><td>English</td></tr>
        <tr><td>Course coordinator</td><td>Dr. Hidden Agh Coordinator</td></tr>
        <tr><td>Lecturer</td><td>Prof. Hidden Agh Lecturer</td></tr>
      </table>
      <h2>Course's learning outcomes</h2>
      <p>W1: Understand consensus algorithms and replication.</p>
      <h2>Program content</h2>
      <p>Logical clocks, Raft, fault tolerance and distributed storage.</p>
    </main></body></html>`;

    const aghRes = await extractDocument(
      { bytes: utf8(aghHtml), contentType: "text/html; charset=utf-8" },
      aghExtractionProfile,
    );
    expect(aghRes.profileId).toBe(AGH_CONNECTOR_ID);
    expect(aghRes.qualityReport.needsReview).toBe(false);
    expect(aghRes.fields.credits).toEqual({
      value: "5",
      system: "ECTS",
      raw: "5",
    });
    expect(allExtractedText(aghRes)).not.toContain("Hidden Agh Coordinator");
    expect(allExtractedText(aghRes)).not.toContain("Hidden Agh Lecturer");

    const lodzHtml = `<html><body><main>
      <h1>Software Engineering</h1>
      <table>
        <tr><td>Course code</td><td>S02-CSC-1SO-00036-00</td></tr>
        <tr><td>Total ECTS points</td><td>6</td></tr>
        <tr><td>Period</td><td>Semester 1</td></tr>
        <tr><td>Language of instruction</td><td>English</td></tr>
        <tr><td>Course coordinator</td><td>Dr. Hidden Lodz Coordinator</td></tr>
        <tr><td>Course instructor(s)</td><td>Mgr. Hidden Lodz One<br/>Mgr. Hidden Lodz Two</td></tr>
      </table>
      <h2>Learning outcomes</h2>
      <p>Specify, design and verify modular software architectures.</p>
      <h2>Course contents</h2>
      <p>Requirements engineering, architecture patterns, testing and CI.</p>
    </main></body></html>`;

    const lodzRes = await extractDocument(
      { bytes: utf8(lodzHtml), contentType: "text/html; charset=utf-8" },
      lodzExtractionProfile,
    );
    expect(lodzRes.profileId).toBe(LODZ_CONNECTOR_ID);
    expect(lodzRes.qualityReport.needsReview).toBe(false);
    expect(lodzRes.fields.code).toBe("S02-CSC-1SO-00036-00");
    expect(lodzRes.fields.credits).toEqual({
      value: "6",
      system: "ECTS",
      raw: "6",
    });
    const lodzText = allExtractedText(lodzRes);
    expect(lodzText).not.toContain("Hidden Lodz Coordinator");
    expect(lodzText).not.toContain("Hidden Lodz One");
    expect(lodzText).not.toContain("Hidden Lodz Two");

    // Live Lodz layout: "Contents - detailed selection" heading + Academic teacher PII label.
    const lodzLiveHtml = `<html><body><main>
      <h1>Databases</h1>
      <table>
        <tr><td>Course code</td><td>W02-CSC-1SO-04032-00</td></tr>
        <tr><td>Total ECTS points</td><td>4</td></tr>
        <tr><td>Period</td><td>Semester 3</td></tr>
        <tr><td>Language of instruction</td><td>English</td></tr>
        <tr><td>Academic teacher</td><td>Dr. Hidden Academic Teacher</td></tr>
      </table>
      <h2>Contents - detailed selection</h2>
      <p>SQL queries, joins, filtering, grouping and aggregate functions.</p>
    </main></body></html>`;

    const lodzLiveRes = await extractDocument(
      { bytes: utf8(lodzLiveHtml), contentType: "text/html; charset=utf-8" },
      lodzExtractionProfile,
    );
    expect(lodzLiveRes.qualityReport.needsReview).toBe(false);
    expect(lodzLiveRes.fields.contents).toContain("SQL queries");
    expect(allExtractedText(lodzLiveRes)).not.toContain(
      "Hidden Academic Teacher",
    );
  });
});

describe("FU-08 · TU Dresden connector (tu-dresden-pdf)", () => {
  it("parses Erasmus list PDFs preserving GER/ENG without lecturers, and extracts module PDFs with legal note intact", async () => {
    const incomingLinks = parseTuDresdenIncomingHtml(
      `<a href="/ing/informatik/ressourcen/dateien/studium/internationales/2026-2027-WiSe-Erasmusmodule-Bachelor.pdf">Bachelor's level</a>
       <a href="/ing/informatik/ressourcen/dateien/studium/internationales/2026-2027-WiSe-Erasmusmodule-Master.pdf">Master's level</a>`,
    );
    expect(incomingLinks).toHaveLength(2);

    const listPdf = buildSyntheticPdf({
      author: "Hidden TUD List Author",
      pages: [
        [
          "Module Code Title ECTS Level Language Responsible Lecturer",
          "INF-25-Ba-ST Software Technology 6 Bachelor GER Prof. Hidden German Lead",
          "INF-25-Ma-FSA-SE Formal Software Engineering 6 Bachelor, Master ENG Prof. Hidden English Lead",
          "INF-25-Ba-Lab Systems Lab 4 Bachelor GER / ENG Dr. Hidden Lab Lead",
        ],
      ],
    });
    const listParsed = await parseTuDresdenErasmusListPdf(listPdf);
    expect(listParsed.droppedMetadataCount).toBe(1);
    expect(listParsed.modules).toEqual([
      {
        code: "INF-25-Ba-ST",
        title: "Software Technology",
        credits: "6",
        level: "Bachelor",
        languages: ["GER"],
        guideUrl:
          "https://tu-dresden.de/ing/informatik/ressourcen/dateien/studium/modulbeschreibungen/inf-25/en/INF-25-Ba-ST.pdf",
      },
      {
        code: "INF-25-Ma-FSA-SE",
        title: "Formal Software Engineering",
        credits: "6",
        level: "Bachelor, Master",
        languages: ["ENG"],
        guideUrl:
          "https://tu-dresden.de/ing/informatik/ressourcen/dateien/studium/modulbeschreibungen/inf-25/en/INF-25-Ma-FSA-SE.pdf",
      },
      {
        code: "INF-25-Ba-Lab",
        title: "Systems Lab",
        credits: "4",
        level: "Bachelor",
        languages: ["GER", "ENG"],
        guideUrl:
          "https://tu-dresden.de/ing/informatik/ressourcen/dateien/studium/modulbeschreibungen/inf-25/en/INF-25-Ba-Lab.pdf",
      },
    ]);
    const listJson = JSON.stringify(listParsed.modules);
    expect(listJson).not.toContain("Hidden German Lead");
    expect(listJson).not.toContain("Hidden English Lead");
    expect(listJson).not.toContain("Hidden Lab Lead");

    const modulePdf = buildSyntheticPdf({
      author: "Hidden TUD Module Author",
      pages: [
        [
          "Only the german version of the module description as part of the study regulations is legally binding.",
          "Module number: INF-25-Ma-FSA-SE",
          "Module name: Software Engineering",
          "Responsible lecturer: Prof. Dr. Hidden Dresden, hidden.dresden@tu-dresden.test",
          "Qualification objectives",
          "Students acquire rigorous methods for formal specification and verification.",
          "Content",
          "Model checking, deductive verification and automated test generation.",
          "Teaching and learning methods",
          "The language of instruction for the lectures and exercises is English.",
          "Credit points and grades",
          "6 credit points",
          "Module frequency: Winter semester",
        ],
      ],
    });

    const extracted = await extractDocument(
      { bytes: modulePdf },
      tuDresdenExtractionProfile,
    );
    expect(extracted.qualityReport.needsReview).toBe(false);
    expect(extracted.fields.code).toBe("INF-25-Ma-FSA-SE");
    expect(extracted.fields.credits).toEqual({
      value: "6",
      system: "CP",
      raw: "6 credit points",
    });
    expect(extracted.fields.languages).toEqual(["English"]);
    expect(extracted.pii.breakdown.metadata).toBe(1);
    expect(extracted.pii.totalRemoved).toBeGreaterThanOrEqual(2);

    const text = allExtractedText(extracted);
    expect(text).toContain("Only the german version of the module description");
    expect(text).not.toContain("Hidden TUD Module Author");
    expect(text).not.toContain("Hidden Dresden");
    expect(text).not.toContain("hidden.dresden@tu-dresden.test");

    // German-taught module keeps `GER` as structured language data (AR-12).
    const germanPdf = buildSyntheticPdf({
      pages: [
        [
          "Module number: INF-25-Ba-ST",
          "Module name: Softwaretechnologie",
          "Language: GER",
          "Credit points and grades: 6 credit points",
          "Content",
          "Objektorientierte Modellierung und Entwurfsmuster.",
        ],
      ],
    });
    const germanRes = await extractDocument(
      { bytes: germanPdf },
      tuDresdenExtractionProfile,
    );
    expect(germanRes.fields.languages).toEqual(["GER"]);
    expect(germanRes.qualityReport.needsReview).toBe(false);
  });
});

describe("FU-09 · Politecnico di Milano connector (polimi-scheda-html)", () => {
  it("strips Lecturer(s)/RicercaPerDocentiPublic.do, skips www4.ceda.polimi.it links, keeps CFU exact, and normalizes footer dates (AR-13)", async () => {
    const manifestoHtml = `<table>
      <tr><th>Code</th><th>Course</th><th>Credits</th><th>Period</th><th>Lecturer(s)</th></tr>
      <tr>
        <td>054443</td>
        <td><a href="/schedaincarico/controller/scheda_pubblica/SchedaPublic.do?c_classe=1001&amp;lang=EN">SOFTWARE ENGINEERING 2</a></td>
        <td>5.0</td>
        <td>1st semester</td>
        <td><a href="/manifesti/RicercaPerDocentiPublic.do?id=99">Prof. Hidden PoliMi</a></td>
      </tr>
      <tr>
        <td>054499</td>
        <td><a href="https://www4.ceda.polimi.it/schedaincarico/SchedaPublic.do?c_classe=9999">LEGACY BLOCKED COURSE</a></td>
        <td>5.0</td>
        <td>1st semester</td>
        <td>Prof. Hidden Legacy</td>
      </tr>
    </table>`;

    const manifesto = parsePolimiManifestoHtml(manifestoHtml);
    expect(manifesto.droppedTeacherCells).toBeGreaterThanOrEqual(2);
    expect(manifesto.skippedBlockedLinks).toBe(1);
    expect(manifesto.guides).toEqual([
      {
        code: "054443",
        title: "SOFTWARE ENGINEERING 2",
        credits: "5.0",
        period: "1st semester",
        guideUrl:
          "https://onlineservices.polimi.it/schedaincarico/controller/scheda_pubblica/SchedaPublic.do?c_classe=1001&lang=EN",
      },
    ]);
    expect(JSON.stringify(manifesto.guides)).not.toContain("Hidden PoliMi");
    expect(JSON.stringify(manifesto.guides)).not.toContain(
      "www4.ceda.polimi.it",
    );

    const makeScheda = (footerDate: string) =>
      utf8(`<!doctype html><html><body><main>
        <h1>SOFTWARE ENGINEERING 2</h1>
        <table>
          <tr><th>ID Code</th><td>054443</td></tr>
          <tr><th>Credits (CFU / ECTS)</th><td>5.0 / 5.00</td></tr>
          <tr><th>Period</th><td>1st semester</td></tr>
          <tr><th>Lecturers: Titolare (Co-titolari)</th><td><a href="https://onlineservices.polimi.it/RicercaPerDocentiPublic.do?id=99">Prof. Hidden Titolare (Dr. Hidden Cotitolare)</a></td></tr>
        </table>
        <h2>Expected learning outcomes</h2>
        <p>Design distributed architectures and apply verification workflows.</p>
        <h2>Topics</h2>
        <p>Requirements engineering, architectural styles, testing and DevOps.</p>
        <h2>Information in English to support internationalization</h2>
        <p>Course offered in English.</p>
        <p>Print date: ${footerDate}</p>
      </main>
      <footer>Politecnico di Milano - ${footerDate}</footer>
      </body></html>`);

    const day1 = makeScheda("30/11/2026");
    const day2 = makeScheda("01/12/2026");

    const fp1 = await computeFingerprints(
      {
        bytes: day1,
        contentType: "text/html; charset=utf-8",
        url: "https://onlineservices.polimi.it/scheda/054443",
      },
      polimiHtmlNormalizer,
    );
    const fp2 = await computeFingerprints(
      {
        bytes: day2,
        contentType: "text/html; charset=utf-8",
        url: "https://onlineservices.polimi.it/scheda/054443",
      },
      polimiHtmlNormalizer,
    );

    // Different raw bytes because of daily footer date, identical AR-13 normalized text hash!
    expect(fp1.fileSha256).not.toBe(fp2.fileSha256);
    expect(fp1.normalizedTextSha256).toBe(fp2.normalizedTextSha256);
    expect(fp1.normalizerVersion).toBe(polimiHtmlNormalizer.version);

    const extracted = await extractDocument(
      { bytes: day1, contentType: "text/html; charset=utf-8" },
      polimiExtractionProfile,
    );
    expect(extracted.qualityReport.needsReview).toBe(false);
    expect(extracted.fields.code).toBe("054443");
    expect(extracted.fields.credits).toEqual({
      value: "5.0",
      system: POLIMI_CREDIT_SYSTEM,
      raw: "5.0 / 5.00",
    });
    expect(extracted.fields.languages).toEqual(["English"]);
    expect(extracted.fields.learningOutcomes).toContain(
      "distributed architectures",
    );
    expect(extracted.fields.contents).toContain("architectural styles");

    const serialized = allExtractedText(extracted);
    expect(serialized).not.toContain("Hidden Titolare");
    expect(serialized).not.toContain("Hidden Cotitolare");
    expect(serialized).not.toContain("RicercaPerDocentiPublic.do");
    expect(serialized).not.toContain("30/11/2026");
  });
});
