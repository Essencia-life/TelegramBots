import type { Bot } from 'grammy';
import { VERCEL_ENV } from '$env/static/private';
import { redis } from '$lib/server/redis';
import ms from 'ms';
import { questions } from '$lib/client/orga/config/quiz.json';

/** Open with https://t.me/<orga bot>?start=quiz. The next question follows once the previous one is answered. */
export class QuizBot {
	constructor(private readonly bot: Bot) {
		bot.command('start', async (ctx, next) => {
			if (ctx.match !== 'quiz') return next();
			await this.sendQuestion(ctx.chat.id, 0);
		});

		bot.on('poll_answer', async (ctx) => {
			const key = this.pollKey(ctx.pollAnswer.poll_id);
			const index = await redis.getdel<number>(key);
			const chatId = ctx.pollAnswer.user?.id;
			if (index === null || !chatId) return;

			if (index + 1 < questions.length) {
				await this.sendQuestion(chatId, index + 1);
			} else {
				await this.bot.api.sendMessage(
					chatId,
					'That was the last question. Thank you for taking the quiz! 🌱'
				);
			}
		});
	}

	private pollKey(pollId: string) {
		return `orgaBot:${VERCEL_ENV}:quiz:poll:${pollId}`;
	}

	private async sendQuestion(chatId: number, index: number) {
		const { question, options, correct_option_id, explanation } = questions[index];
		const { poll } = await this.bot.api.sendPoll(
			chatId,
			`(${index + 1}/${questions.length}) ${question}`,
			options.map((text) => ({ text })),
			{
				type: 'quiz',
				// poll_answer updates only arrive for non-anonymous polls
				is_anonymous: false,
				correct_option_ids: [correct_option_id],
				explanation
			}
		);
		await redis.set(this.pollKey(poll.id), index, { px: ms('7d') });
	}
}
