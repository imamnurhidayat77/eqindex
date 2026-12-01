'use client';
import { useEffect, useState } from 'react';
import ManageTable from '../../../components/AdminTable';
import { useAdminApi } from '../../../components/useAdminApi';

export default function ManageHorses() {
  const call = useAdminApi();
  const [breeders, setBreeders] = useState([]);
  // Breeder names from Admin → Breeders, offered while typing. Admin only;
  // other roles just get a plain text field.
  useEffect(() => { call('/admin/breeders').then((rows) => setBreeders((rows || []).map((b) => b.name))).catch(() => {}); }, []);
  return (
    <ManageTable
      title="Horses" sub="Edit profile fields and fix names. Photos off means the owner opted out of public galleries. Horses with rounds cannot be deleted."
      base="horses" profile={(r) => { const id = r.slug || r.id; return id ? `/horses/${id}` : null; }}
      filters={[
        { k: 'vis', label: 'Visibility', options: [{ value: 'public', label: 'Public' }, { value: 'anonymous', label: 'Hidden' }], match: (r, v) => (r.visibility || 'public') === v },
        { k: 'photos', label: 'Photos', options: [{ value: 'in', label: 'In galleries' }, { value: 'out', label: 'Opted out' }], match: (r, v) => (v === 'out') === (r.photo_hidden === true) },
        { k: 'starts', label: 'Starts', options: [{ value: 'none', label: 'No rounds' }, { value: 'some', label: 'Has rounds' }], match: (r, v) => (v === 'none') === !Number(r.starts) },
      ]}
      columns={[
        { k: 'name', label: 'Horse' }, { k: 'breed', label: 'Breed' },
        { k: 'sire', label: 'Sire' }, { k: 'starts', label: 'Starts', num: true },
        { k: 'visibility', label: 'Visibility', toggle: { field: 'visibility', on: 'public', off: 'anonymous', onLabel: 'Public', offLabel: 'Hidden' } },
        { k: 'photo_hidden', label: 'Photos', toggle: { field: 'photo_hidden', on: false, off: true, onLabel: 'In galleries', offLabel: 'Opted out' } },
      ]}
      fields={[
        { k: 'name', label: 'Name' }, { k: 'breed', label: 'Breed' },
        { k: 'gender', label: 'Gender', options: ['Mare', 'Gelding', 'Stallion', 'Filly', 'Colt', 'Unknown'] },
        { k: 'sire', label: 'Sire' }, { k: 'dam', label: 'Dam' }, { k: 'damsire', label: 'Damsire' },
        { k: 'breeder', label: 'Breeder', hint: 'Pick from Admin → Breeders. A new name is added there.', suggestions: breeders }, { k: 'year_of_birth', label: 'Year of birth' },
        { k: 'color', label: 'Colour' }, { k: 'height', label: 'Height', placeholder: 'e.g. 16.2hh' },
        { k: 'country', label: 'Country' }, { k: 'image_url', label: 'Image URL' },
        { k: 'visibility', label: 'Visibility', hint: 'Anonymous hides the name on the public site.', options: [{ value: 'public', label: 'Public' }, { value: 'anonymous', label: 'Anonymous' }] },
      ]}
    />
  );
}
