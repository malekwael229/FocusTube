// domutils 4 has the security fixes, but cheerio's css-select still needs the helpers it dropped.
// Remove this folder once cheerio supports domutils 4.
export * from "domutils-fixed";
export { hasChildren, isCDATA, isComment, isDocument, isTag, isText } from "domhandler";
