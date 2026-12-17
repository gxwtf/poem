import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { cookies } from 'next/headers'
import { getIronSession } from 'iron-session'
import { SessionData, sessionOptions } from '@/lib/iron'
import { booksForVersion, currentSemester, defaultBooksFor } from '@/lib/perfect-dictation'
import { getBookSelection } from '@/lib/perfect-dictation-service'

const prisma = new PrismaClient();

// 基于年级的推荐算法
export async function GET(request: NextRequest) {
	try {
		const session = await getIronSession<SessionData>(await cookies(), sessionOptions);
		const grade = session.grade || 0;
		const userId = session.isLoggedIn && typeof session.userid === 'number' && session.userid > 0
			? session.userid
			: 0;
		const loggedIn = userId > 0;
		const requestedVersion = new URL(request.url).searchParams.get('version');
		const fallbackVersion = loggedIn
			? (session.version === 'junior' ? 'junior' : 'senior')
			: (grade >= 7 && grade <= 9 ? 'junior' : 'senior');
		const version =
			requestedVersion === 'junior' || requestedVersion === 'senior'
				? requestedVersion
				: fallbackVersion;
		const defaultBooks = defaultBooksFor(grade, currentSemester(), version);

		// 完胜默写、小游戏和首页推荐共用同一份用户自选册次；这里只取当前学段可用的册次
		let customBooks: string[] = [];
		if (userId > 0) {
			const stored = await getBookSelection(userId);
			const allowed = booksForVersion(version);
			customBooks = stored.filter((book) => allowed.includes(book));
		}

		// 构建查询条件：有自选册次时按自选；否则按年级已学册次，没有册次限制就取当前学段全部
		const poemWhereClause = customBooks.length > 0
			? { version, tags: { hasSome: customBooks } }
			: (defaultBooks ? { version, tags: { hasSome: defaultBooks } } : { version });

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
