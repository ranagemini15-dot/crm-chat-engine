import { revalidatePath, revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';

export async function POST() {
  revalidateTag('channels');
  revalidatePath('/channels');
  return NextResponse.json({ ok: true, revalidated: true });
}
