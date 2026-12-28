// Makes the small pictures the site shows for each paper, in images/generated (not in git).
// The deploy runs it (.github/workflows/jekyll.yml), so nobody has to. To see the
// pictures of a new paper on this computer as well:
//
//   npm ci --prefix _scripts && node _scripts/previews.mjs
//
// w900, w2000: every figure in images/preview, for the cards and for the window
// pages: the first page of every paper in papers.bib; only missing ones are fetched
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import * as mupdf from "mupdf";

const figures = "images/preview";
const made = "images/generated";
["w900", "w2000", "pages"].forEach((name) => fs.mkdirSync(`${made}/${name}`, { recursive: true }));

await Promise.all(
  fs.readdirSync(figures).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).flatMap((name) =>
    [900, 2000].map((width) =>
      sharp(`${figures}/${name}`, { limitInputPixels: false })
        .flatten({ background: "#fff" })
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toFile(`${made}/w${width}/${path.parse(name).name}.webp`)
        .catch((error) => console.log(`${name}: skipped (${error.message}); the site will show the original`))
    )
  )
);
console.log("figures done");

const bib = fs.readFileSync("_bibliography/papers.bib", "utf8");
for (const entry of bib.split(/^(?=@\w+\s*\{)/m)) {
  const key = entry.match(/^@\w+\s*\{\s*([^,\s]+)/)?.[1];
  const field = (name) => entry.match(new RegExp(`^\\s*${name}\\s*=\\s*\\{([^}]*)\\}`, "m"))?.[1].trim();
  const source = field("arxiv");
  const out = `${made}/pages/${key}.webp`;
  if (!key || !source || fs.existsSync(out)) continue;

  try {
    let data;
    if (source.includes("://")) {
      const response = await fetch(source.replace("/abs/", "/pdf/"), { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = Buffer.from(await response.arrayBuffer());
      await new Promise((resolve) => setTimeout(resolve, 3000)); // be gentle with arXiv
    } else {
      data = fs.readFileSync(source.slice(1));
    }
    const page = mupdf.Document.openDocument(data, "application/pdf").loadPage(0);
    const [x0, , x1] = page.getBounds();
    const zoom = 1100 / (x1 - x0);
    const png = page.toPixmap(mupdf.Matrix.scale(zoom, zoom), mupdf.ColorSpace.DeviceRGB, false).asPNG();
    await sharp(png).webp({ quality: 80 }).toFile(out);
    console.log(`${key}: done`);
  } catch (error) {
    console.log(`${key}: skipped (${error.message}); the card will show the figure`);
  }
}
