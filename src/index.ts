import { crawlSiteAsync } from "./crawl.js";
import { writeJSONReport } from "./report.js";

async function main() {
  const args = process.argv;
  if (args.length < 5) {
    console.error("Usage: npm run start <URL> <maxConcurrency> <maxPages>");
    process.exit(1);
  }

  const baseURL = args[2];
  const maxConcurrency = parseInt(args[3]);
  const maxPages = parseInt(args[4]);

  if (isNaN(maxConcurrency) || isNaN(maxPages)) {
    console.error("Error: maxConcurrency and maxPages must be numbers");
    process.exit(1);
  }

  console.log(`Starting crawler at ${baseURL}`);
  const pages = await crawlSiteAsync(baseURL, maxConcurrency, maxPages);

  console.log("Finished crawling.");
  writeJSONReport(pages, "report.json");
  const firstPage = Object.values(pages)[0];
  if (firstPage) {
    console.log(
      `First page record: ${firstPage["url"]} - ${firstPage["heading"]}`,
    );
  }

  process.exit(0);
}

main();

