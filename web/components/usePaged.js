'use client';
import { useEffect, useState } from 'react';

// Client-side paging for admin lists that load a bounded slice at once.
// Returns the visible rows plus props for <Pagination>. Goes back to page 1
// whenever the list itself changes (new search, filter or tab).
export function usePaged(list, initialPerPage = 25) {
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(initialPerPage);
  useEffect(() => { setPage(1); }, [list]);
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / perPage));
  const safePage = Math.min(page, pages);
  const view = list.slice((safePage - 1) * perPage, safePage * perPage);
  return {
    view,
    pager: { page: safePage, pages, setPage, perPage, setPerPage, total, perPageOptions: [25, 50, 100], variant: 'input' },
  };
}
