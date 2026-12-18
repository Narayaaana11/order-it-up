'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function SetupRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/auth/login/');
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
      <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
    </div>
  );
}
