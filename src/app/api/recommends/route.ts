import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { cookies } from 'next/headers'
import { getIronSession } from 'iron-session'
import { SessionData, sessionOptions } from '@/lib/iron'
import { currentSemester, defaultBooksFor } from '@/lib/perfect-dictation'

const prisma = new PrismaClient();

// 基于年级的推荐算法
export async function GET(request: NextRequest) {
	try {
		const session = await getIronSession<SessionData>(await cookies(), sessionOptions);
		const grade = session.grade || 0;
		const version = grade >= 7 && grade <= 9 ? 'junior' : 'senior';
		const defaultBooks = defaultBooksFor(grade, currentSemester(), version);

		// 构建查询条件
		// 高三上下学期都覆盖整个高中范围；其余年级按已学册次推荐
		const poemWhereClause = grade === 12
			? { version: 'senior' }
			: (defaultBooks ? { tags: { hasSome: defaultBooks } } : {});

		// 首先获取所有符合条件的古诗文
		const allPoems = await prisma.poem.findMany({
			where: poemWhereClause,
		});

		// 在应用层随机选择6首古诗文
		const shuffledPoems = [...allPoems].sort(() => Math.random() - 0.5);
		const poems = shuffledPoems.slice(0, 6);

		// 从推荐的诗文中获取作者名称列表（根据实际模型，author是string类型）
		const authorNames = [...new Set(poems.map(poem => poem.author).filter((author): author is string => !!author))];

		// 获取作者推荐（从推荐的诗文中的作者名称随机选择）
		let authors = [];
		if (authorNames.length > 0) {
			// 首先获取所有符合条件的作者
			const allMatchingAuthors = await prisma.author.findMany({
				where: {
					name: { in: authorNames }
				}
			});
			
			// 在应用层随机选择4位作者
			const shuffledAuthors = [...allMatchingAuthors].sort(() => Math.random() - 0.5);
			authors = shuffledAuthors.slice(0, 4);
		} else {
			// 如果没有推荐的作者，先获取所有作者
			const allAuthors = await prisma.author.findMany();
			
			// 在应用层随机选择4位作者
			const shuffledAuthors = [...allAuthors].sort(() => Math.random() - 0.5);
			authors = shuffledAuthors.slice(0, 4);
		}

		// 首先获取所有文章
		const allArticles = await prisma.article.findMany();
		
		// 在应用层随机选择4篇文章
		const shuffledArticles = [...allArticles].sort(() => Math.random() - 0.5);
		const articles = shuffledArticles.slice(0, 4);

		// 处理古诗文内容
		const processedPoems = poems.map(poem => ({
			...poem,
			content: poem.content ? poem.content.replace(/[#\/]/g, '') : poem.content
		}));

		return Response.json({
			poems: processedPoems,
			authors,
			articles
		});

	} catch (error) {
		console.error('Error fetching recommends:', error);
		return Response.json(
			{ error: '获取推荐数据失败' },
			{ status: 500 }
		);
	}
}
