'use client';
import { useEffect, useState } from 'react';
import ManageTable from '../../../components/AdminTable';
import { useAdminApi } from '../../../components/useAdminApi';
import { keyOptions, keyLabel, FALLBACK_CATS } from '../../../lib/categories';

// Rider category options come from the rider_categories master table
// (Admin → Categories). Stored values are master keys.
export default function ManageRiders() {
  const call = useAdminApi();
  const [cats, setCats] = useState(null);
  useEffect(() => {
    let live = true;
    call('/admin/categories').then((d) => { if (live) setCats(d || []); }).catch(() => { if (live) setCats([]); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const list = cats === null ? FALLBACK_CATS : cats;
  const opts = keyOptions(list);
  return (
    <ManageTable
      title="Riders" sub="Edit regions, rider categories and bios. The category drives Weekend Best buckets. Riders with rounds cannot be deleted."
      base="riders" profile={(r) => `/riders/${r.slug || r.id}`}
      filters={[
        { k: 'cat', label: 'Category', options: opts.filter((o) => o.value), match: (r, v) => r.series_category === v },
        { k: 'vis', label: 'Visibility', options: [{ value: 'public', label: 'Public' }, { value: 'anonymous', label: 'Hidden' }], match: (r, v) => (r.visibility || 'public') === v },
        { k: 'photos', label: 'Photos', options: [{ value: 'in', label: 'In galleries' }, { value: 'out', label: 'Opted out' }], match: (r, v) => (v === 'out') === (r.photo_hidden === true) },
        { k: 'starts', label: 'Starts', options: [{ value: 'none', label: 'No rounds' }, { value: 'some', label: 'Has rounds' }], match: (r, v) => (v === 'none') === !Number(r.starts) },
      ]}
      columns={[
        { k: 'name', label: 'Rider' }, { k: 'region', label: 'Region' },
        { k: 'series_category', label: 'Category', render: (r) => keyLabel(list, r.series_category) },
        { k: 'starts', label: 'Starts', num: true },
        { k: 'visibility', label: 'Visibility', toggle: { field: 'visibility', on: 'public', off: 'anonymous', onLabel: 'Public', offLabel: 'Hidden' } },
        { k: 'photo_hidden', label: 'Photos', toggle: { field: 'photo_hidden', on: false, off: true, onLabel: 'In galleries', offLabel: 'Opted out' } },
      ]}
      fields={[
        { k: 'name', label: 'Name' }, { k: 'region', label: 'Region' },
        { k: 'series_category', label: 'Rider category', hint: 'Drives Weekend Best buckets.', options: opts },
        { k: 'visibility', label: 'Visibility', hint: 'Anonymous hides the name on the public site.', options: [{ value: 'public', label: 'Public' }, { value: 'anonymous', label: 'Anonymous' }] },
        { k: 'first_name', label: 'First name' }, { k: 'last_name', label: 'Last name' },
        { k: 'nationality', label: 'Nationality' }, { k: 'image_url', label: 'Image URL' },
        { k: 'bio', label: 'Bio', type: 'textarea' },
      ]}
    />
  );
}
