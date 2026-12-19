import { redirect } from 'next/navigation';
import { isLegalDoc } from '../../../lib/site-info-content';

export default async function RootLegalRedirect({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  redirect(isLegalDoc(doc) ? `/zh/legal/${doc}` : '/zh/help');
}
