'use client';
import { Suspense, use } from 'react';
import ProductEditor from '../../../../../components/eq365/ProductEditor';

export default function EditEq365Product({ params }) {
  const { id } = use(params);
  return <Suspense><ProductEditor id={id} /></Suspense>;
}
