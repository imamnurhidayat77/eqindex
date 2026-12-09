// Header entries: plain tabs, and tabs that share a group folded into one
// { group, label, items } entry at the place of its first tab. A group with
// a single tab left on this site (or for visitors) stays a plain tab.
export function groupNav(items) {
  const out = [];
  for (const item of items) {
    if (!item.group || items.filter((i) => i.group === item.group).length < 2) {
      out.push(item.group ? { ...item, label: item.group } : item);
      continue;
    }
    const entry = out.find((e) => e.group === item.group && e.items);
    if (entry) entry.items.push(item);
    else {
      const group = { group: item.group, label: item.group, href: `group:${item.group}`, items: [item] };
      group.match = (p) => group.items.some((i) => i.match(p));
      out.push(group);
    }
  }
  return out;
}
