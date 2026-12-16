import { NextRequest } from "next/server"
import { PrismaClient } from "@prisma/client"
import {
	isPinyinQuery,
	matchesPinyinText,
	normalizePinyinText,
} from "@/lib/pinyin-search"

const prisma = new PrismaClient()

type MatchType = 'name' | 'dynasty' | 'epithet' | 'tags'

interface AuthorSearchResult {
	id: string
	name: string
	dynasty: string
	epithet: string
	tags: string[]
	matchType: MatchType
	avatar?: string
}

interface SearchResult {
	name: string
	dynasty: string
	epithet: string
	tags: string[]
	matchType: MatchType
	avatar?: string
}

const MATCH_PRIORITY: Record<MatchType, number> = {
	name: 1,
	dynasty: 2,
	epithet: 3,
	tags: 4,
}

export async function GET(request: NextRequest) {
	const { searchParams } = new URL(request.url)
	const query = searchParams.get('q')

	if (!query || query.trim() === '') {
		return Response.json({ results: [] })
	}

	try {
		// 搜索作者名
		const nameResults = await prisma.author.findMany({
			where: {
				name: {
					contains: query,
					mode: 'insensitive'
				}
			},
			take: 10
		})

		// 搜索朝代
		const dynastyResults = await prisma.author.findMany({
			where: {
				dynasty: {
					contains: query,
					mode: 'insensitive'
				}
			},
			take: 10
		})

		// 搜索称号
		const epithetResults = await prisma.author.findMany({
			where: {
				epithet: {
					contains: query,
					mode: 'insensitive'
				}
			},
			take: 10
		})

		// 搜索标签
		const tagResults = await prisma.author.findMany({
			where: {
				tags: {
					has: query
				}
			},
			take: 10
		})

		const normalResults: AuthorSearchResult[] = [
			...nameResults.map(author => ({
				id: author.id,
				name: author.name,
				dynasty: author.dynasty || '',
				epithet: author.epithet || '',
				tags: author.tags,
				matchType: 'name' as const,
				avatar: author.avatar || undefined,
			})),
			...dynastyResults.map(author => ({
				id: author.id,
				name: author.name,
				dynasty: author.dynasty || '',
				epithet: author.epithet || '',
				tags: author.tags,
				matchType: 'dynasty' as const,
				avatar: author.avatar || undefined,
			})),
			...epithetResults.map(author => ({
				id: author.id,
				name: author.name,
				dynasty: author.dynasty || '',
				epithet: author.epithet || '',
				tags: author.tags,
				matchType: 'epithet' as const,
				avatar: author.avatar || undefined,
			})),
			...tagResults.map(author => ({
				id: author.id,
				name: author.name,
				dynasty: author.dynasty || '',
				epithet: author.epithet || '',
				tags: author.tags,
				matchType: 'tags' as const,
				avatar: author.avatar || undefined,
			})),
		]

		const pinyinResults = isPinyinQuery(query)
			? await searchAuthorsByPinyin(query)
			: []

		const bestById = new Map<string, AuthorSearchResult>()
		for (const result of [...normalResults, ...pinyinResults]) {
			const existing = bestById.get(result.id)
			if (
				!existing ||
				MATCH_PRIORITY[result.matchType] < MATCH_PRIORITY[existing.matchType]
			) {
				bestById.set(result.id, result)
			}
		}

		const uniqueResults = Array.from(bestById.values()).sort((a, b) => {
			return MATCH_PRIORITY[a.matchType] - MATCH_PRIORITY[b.matchType]
		})

		const formattedResults: SearchResult[] = uniqueResults.slice(0, 40).map(author => ({
			name: author.name,
			dynasty: author.dynasty,
			epithet: author.epithet,
			tags: author.tags,
			matchType: author.matchType,
			avatar: author.avatar
		}))

		return Response.json({ results: formattedResults })
	} catch (error) {
		console.error('Author search error:', error)
		return Response.json({ error: '作者搜索失败' }, { status: 500 })
	}
}

async function searchAuthorsByPinyin(query: string): Promise<AuthorSearchResult[]> {
	const normalizedQuery = normalizePinyinText(query)
	if (normalizedQuery.length < 2) return []

	const authors = await prisma.author.findMany()
	const results: AuthorSearchResult[] = []

	for (const author of authors) {
		const nameMatched = matchesPinyinText(author.name, normalizedQuery)
		const dynastyMatched = matchesPinyinText(author.dynasty, normalizedQuery)
		const epithetMatched = matchesPinyinText(author.epithet, normalizedQuery)
		const tagsMatched = author.tags.some(tag => matchesPinyinText(tag, normalizedQuery))

		let matchType: MatchType | null = null
		if (nameMatched) matchType = 'name'
		else if (dynastyMatched) matchType = 'dynasty'
		else if (epithetMatched) matchType = 'epithet'
		else if (tagsMatched) matchType = 'tags'

		if (!matchType) continue

		results.push({
			id: author.id,
			name: author.name,
			dynasty: author.dynasty || '',
			epithet: author.epithet || '',
			tags: author.tags,
			matchType,
			avatar: author.avatar || undefined,
		})
	}

	return results
}
