import type { Metadata } from "next"
import { PublicVocabulary } from "@/components/vocabulary/public-vocabulary"

export const metadata: Metadata = {
    title: "文言字词积累 - 广学古诗文",
    description: "按字词查看经过同义去重的公开释义，以及有出处的课内和古籍例句",
}

export default function VocabularyPage() {
    return <PublicVocabulary />
}
