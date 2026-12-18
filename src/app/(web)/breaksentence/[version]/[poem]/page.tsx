"use client"

import { useParams } from 'next/navigation';

import { SiteHeader } from '@/components/site-header';
import { BreakSentenceGame } from '@/components/games/break-sentence-game';

export default function BreakSentencePage() {
    const params = useParams();
    const version = params.version as 'junior' | 'senior';
    const poemTitle = decodeURIComponent(params.poem as string);

    return (
        <div className="flex flex-col min-h-screen">
            <SiteHeader
                data={[{ name: '古诗文', href: '/overview' }, { name: poemTitle, href: `/poem/${version}/${poemTitle}` }]}
                now="句读知不知"
            />
            <BreakSentenceGame version={version} poemTitle={poemTitle} />
        </div>
    );
}
