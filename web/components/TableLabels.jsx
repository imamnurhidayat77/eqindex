'use client';
import { useEffect } from 'react';

// Phones show tables inside a `.m-cards` wrapper as one card per row (CSS in
// app/site.module.css). The card needs each cell's column name, so copy the
// header text onto every body cell as data-label. Mounted once in the root
// layout; a MutationObserver relabels after filtering, sorting and paging.
// Header text with a space between its parts ("Copper" + "1.00-1.20m").
function headerText(th) {
  const parts = [];
  const walk = document.createTreeWalker(th, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const t = walk.currentNode.nodeValue.trim(); if (t) parts.push(t); }
  return parts.join(' ');
}

export function labelCells(root) {
  for (const table of root.querySelectorAll('.m-cards table')) {
    const heads = [...(table.tHead?.rows[0]?.cells || [])].map(headerText);
    for (const body of table.tBodies) {
      for (const tr of body.rows) {
        let col = 0;
        for (const td of tr.cells) {
          const label = td.colSpan === 1 ? heads[col] || '' : '';
          if ((td.dataset.label || '') !== label) {
            if (label) td.dataset.label = label;
            else delete td.dataset.label;
          }
          col += td.colSpan;
        }
      }
    }
  }
}

export default function TableLabels() {
  useEffect(() => {
    let frame = 0;
    const run = () => { frame = 0; labelCells(document); };
    run();
    const mo = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(run); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  return null;
}
