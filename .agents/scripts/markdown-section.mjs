export function section(text, heading) {
  const lines = text.split("\n");
  const at = lines.indexOf(heading);
  if (at < 0 || at !== lines.lastIndexOf(heading)) throw new Error("절 확인 필요: " + heading);
  const end = new RegExp("^#{1," + heading.indexOf(" ") + "} ");
  const next = lines.findIndex((line, i) => i > at && end.test(line));
  return lines.slice(at, next < 0 ? undefined : next).join("\n").trim();
}
