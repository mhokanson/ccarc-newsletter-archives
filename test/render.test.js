import test from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown } from "../src/render.js";

test("renders Markdown inside markdown=1 div and preserves its style", () => {
  const markdown = `<div markdown="1" style="border-left: 4px solid gray;">
**Bold text**
Second line
</div>`;

  const html = renderMarkdown(markdown);
  assert.match(html, /<div\s+style="border-left: 4px solid gray;">/);
  assert.match(html, /<strong>Bold text<\/strong>/);
  assert.match(html, /Second line/);
  assert.match(html, /<br>/);
});

test("preserves raw HTML and line breaks", () => {
  const html = renderMarkdown(
    '<h5 style="color: rgb(49,91,135)">A heading</h5>\nFirst line\nSecond line',
  );
  assert.match(html, /<h5 style="color: rgb\(49,91,135\)">A heading<\/h5>/);
  assert.match(html, /First line<br>Second line/);
});

test("renders __When:__ labels on their own lines", () => {
  const html = renderMarkdown("__When:__ Tuesday 7 PM\n__Where:__ The clubhouse");
  assert.match(html, /<strong>When:<\/strong> Tuesday 7 PM/);
  assert.doesNotMatch(html, /Tuesday 7 PM Where:/);
});
