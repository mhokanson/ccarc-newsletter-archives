import { marked } from "marked";

const blockPattern =
  /<div\b([^>]*)\bmarkdown\s*=\s*["']1["']([^>]*)>([\s\S]*?)<\/div>/gi;
const rawHtmlPattern =
  /<(?:h[1-6]|p|div)\b[^>]*>[\s\S]*?<\/(?:h[1-6]|p|div)>|<(?:img|hr|br)\b[^>]*>/gi;

export function renderMarkdown(markdown) {
  let source = markdown.replace(/\r\n?/g, "\n");
  source = source.replace(
    /^__When:__\s*(.*)$/gm,
    '<div class="when-line"><strong>When:</strong> $1</div>',
  );

  const blocks = [];
  source = source.replace(blockPattern, (_match, openingAttributes, closingAttributes, inner) => {
    const attributes = `${openingAttributes}${closingAttributes}`;
    const styleMatch = attributes.match(/\bstyle\s*=\s*(["'])([\s\S]*?)\1/i);
    const style = styleMatch ? ` style="${escapeHtml(styleMatch[2])}"` : "";
    const placeholder = `CCARC_DIV_BLOCK_${blocks.length}_END`;
    blocks.push(
      `<div${style}>${marked.parse(inner.trim(), { breaks: true, gfm: true }).trim()}</div>`,
    );
    return placeholder;
  });

  const rawHtml = [];
  source = source.replace(rawHtmlPattern, (match) => {
    const placeholder = `CCARC_RAW_HTML_${rawHtml.length}_END`;
    rawHtml.push(match);
    return placeholder;
  });

  const segments = source.split(
    /(CCARC_(?:DIV_BLOCK|RAW_HTML)_\d+_END)/,
  );

  return segments
    .map((segment) => {
      const divMatch = segment.match(/^CCARC_DIV_BLOCK_(\d+)_END$/);
      if (divMatch) return blocks[Number(divMatch[1])];

      const rawMatch = segment.match(/^CCARC_RAW_HTML_(\d+)_END$/);
      if (rawMatch) return rawHtml[Number(rawMatch[1])];

      return marked.parse(segment, { breaks: true, gfm: true });
    })
    .join("");
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
