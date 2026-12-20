import type { Metadata } from "next"
import { VocabularyWorkspace } from "@/components/vocabulary/vocabulary-workspace"

export const metadata: Metadata = {
    title: "我的积累本 - 广学古诗文",
    description: "创建字词积累本，记录字词、释义和例句，并决定每一行是否公开",
}

export default function MyVocabularyPage() {
    return <VocabularyWorkspace />
}
