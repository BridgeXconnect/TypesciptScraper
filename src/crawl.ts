import { JSDOM } from 'jsdom'
import pLimit from 'p-limit';




export function normalizeURL(url: string) {
  const urlObj = new URL(url);
  let fullPath = `${urlObj.host}${urlObj.pathname}`;
  if (fullPath.slice(-1) === "/") {
    fullPath = fullPath.slice(0, -1);
  }
  return fullPath;
}


export async function getHTML(url: string) {
  console.log(`crawling ${url}`);

  let res;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": "BootCrawler/1.0" },
    });
  } catch (err) {
    throw new Error(`Got Network error: ${(err as Error).message}`);
  }

  if (res.status > 399) {
    console.log(`Got HTTP error: ${res.status} ${res.statusText}`);
    return;
  }

  const contentType = res.headers.get("content-type");
  if (!contentType || !contentType.includes("text/html")) {
    console.log(`Got non-HTML response: ${contentType}`);
    return;
  }

  return res.text();
}

export function getHeadingFromHTML(html: string): string{
    const dom = new JSDOM(html);
    const h1 = dom.window.document.querySelector('h1');
    const h2 = dom.window.document.querySelector('h2');
if (!h1) {
    return h2 ? h2.textContent : '';
}
return h1.textContent; 
};

export function getFirstParagraphFromHTML(html: string): string{
    const dom = new JSDOM(html);
    const paragraph = dom.window.document.querySelector('main p');
    const p = dom.window.document.querySelector('p');
if (!paragraph) {
    return p ? p.textContent : '';
}
return paragraph.textContent; 
};

export function getURLsFromHTML(html: string, baseURL: string): string[] {
    const dom = new JSDOM(html);
    const links = dom.window.document.querySelectorAll('a');
    return Array.from(links).map(link => {
        const href = link.getAttribute('href');
        if (!href) return '';
        if (!href.startsWith('/') && !href.startsWith('http')) return ''
        try {
            return new URL(href, baseURL).toString();
        } catch {
            return '';
        }
    }).filter((v): v is string => !!v);
}
export function getImagesFromHTML(html: string, baseURL: string): string[] {
    const dom = new JSDOM(html);
    const images = dom.window.document.querySelectorAll('img');
    return Array.from(images).map(img => {
        const src = img.getAttribute('src');
        if (!src) return '';
        if (!src.startsWith('/') && !src.startsWith('http')) return '';
        try {
            return new URL(src, baseURL).toString();
        } catch {
            return '';
        }
    }).filter((v): v is string => !!v);
}
export type ExtractedPageData = {
    url: string; 
    heading: string;
    first_paragraph: string;
    outgoing_links: string[];
    image_urls: string[];
}

export function extractPageData(html: string, pageURL: string): ExtractedPageData {
    const heading = getHeadingFromHTML(html);
    const first_paragraph = getFirstParagraphFromHTML(html);
    const outgoing_links = getURLsFromHTML(html, pageURL);
    const image_urls = getImagesFromHTML(html, pageURL);

    return {
        url: pageURL,
        heading,
        first_paragraph,
        outgoing_links,
        image_urls
    };
}


export async function crawlPage(
  baseURL: string,
  currentURL: string,
  pages: Record<string, ExtractedPageData>
) : Promise<Record<string, ExtractedPageData>> {
  const baseURLObj = new URL(baseURL);
  const currentURLObj = new URL(currentURL);

  if (baseURLObj.hostname !== currentURLObj.hostname) {
    return pages;
  }

  const normalizedCurrentURL = normalizeURL(currentURL);
  if (pages[normalizedCurrentURL]) {
    return pages;
  }

  let html: string | undefined;
  try {
    html = await getHTML(currentURL);
  } catch (err) {
    console.log(`Error fetching ${currentURL}: ${(err as Error).message}`);
    return pages;
  }

  if (!html) {
    console.log(`No HTML found at ${currentURL}`);
    return pages;
  }

  const data = extractPageData(html, currentURL);
  pages[normalizedCurrentURL] = data;

  for (const nextURL of data.outgoing_links) {
    pages = await crawlPage(baseURL, nextURL, pages);
  }

  return pages;
}

export async function crawl(baseURL: string) {
  const pages: Record<string, ExtractedPageData> = {};
  return await crawlPage(baseURL, baseURL, pages);
}   

class ConcurrentCrawler {
  private baseURL: string;
  private pages: Record<string, ExtractedPageData>;
  private limit: <T>(fn: () => Promise<T>) => Promise<T>;
  maxPages: number;
  shouldStop: boolean = false;
  allTasks: Set<Promise<void>> = new Set();
  private claimedURLs: Set<string> = new Set();

  constructor(baseURL: string, maxConcurrency: number = 5, maxPages: number = 100) {
    this.baseURL = baseURL;
    this.pages = {};
    this.limit = pLimit(maxConcurrency);
    this.maxPages = maxPages;
  }

  private addPageVisit(normalizedURL: string): boolean {
    if (this.shouldStop) return false;

    if (this.claimedURLs.has(normalizedURL)) {
      return false;
    }

    if (this.claimedURLs.size >= this.maxPages) {
      this.shouldStop = true;
      console.log("Reached maximum number of pages to crawl.");
      return false;
    }

    this.claimedURLs.add(normalizedURL);
    return true;
  }

  private async getHTML(currentURL: string): Promise<string> {
    return await this.limit(async () => {
      let res;
      try {
        res = await fetch(currentURL, {
          headers: { "User-Agent": "BootCrawler/1.0" },
        });
      } catch (err) {
        throw new Error(`Got Network error: ${(err as Error).message}`);
      }

      if (res.status > 399) {
        throw new Error(`Got HTTP error: ${res.status} ${res.statusText}`);
      }

      const contentType = res.headers.get("content-type");
      if (!contentType || !contentType.includes("text/html")) {
        throw new Error(`Got non-HTML response: ${contentType}`);
      }

      return res.text();
    });
  }

  private async crawlPage(currentURL: string): Promise<void> {
    if (this.shouldStop) return;

    const currentURLObj = new URL(currentURL);
    const baseURLObj = new URL(this.baseURL);

    if (currentURLObj.hostname !== baseURLObj.hostname) return;

    const normalizedURL = normalizeURL(currentURL);
    if (!this.addPageVisit(normalizedURL)) return;

    console.log(`crawling ${currentURL}`);
    let html = "";
    try {
      html = await this.getHTML(currentURL);
    } catch (err) {
      console.log(`${(err as Error).message}`);
      return;
    }

    const data = extractPageData(html, currentURL);
    this.pages[normalizedURL] = data;

    for (const nextURL of data.outgoing_links) {
      if (this.shouldStop) return;
      let task: Promise<void>;
      task = this.crawlPage(nextURL).finally(() => this.allTasks.delete(task));
      this.allTasks.add(task);
    }
  }

  async crawl(): Promise<Record<string, ExtractedPageData>> {
    let task: Promise<void>;
    task = this.crawlPage(this.baseURL).finally(() => this.allTasks.delete(task));
    this.allTasks.add(task);

    while (this.allTasks.size > 0) {
      await Promise.all([...this.allTasks]);
    }

    return this.pages;
  }
}

export async function crawlSiteAsync(
  baseURL: string,
  maxConcurrency: number = 5,
  maxPages: number = 100,
): Promise<Record<string, ExtractedPageData>> {
  const crawler = new ConcurrentCrawler(baseURL, maxConcurrency, maxPages);
  return await crawler.crawl();
}
