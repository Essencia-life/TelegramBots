import { GrammyError, type Bot } from 'grammy';
import { createHash } from 'node:crypto';
import { BOT_HOME_GROUP_CHAT_ID, VERCEL_ENV } from '$env/static/private';
import { redis } from '$lib/server/redis';
import ms from 'ms';

const moreThanThreeWords = (text: string) => text.trim().split(/\s+/, 4).length > 3;

interface PostedMessage {
	messageId: number;
	threadId?: number;
}

/**
 * Telegram does not tell bots about deleted messages, so the original is probed: removing the reaction of the bot changes
 * nothing visible on an existing message and fails for a deleted one. Unclear errors count as "still there".
 */
async function exists(bot: Bot, chatId: number, messageId: number) {
	try {
		await bot.api.setMessageReaction(chatId, messageId, []);
	} catch (error) {
		return !(error instanceof GrammyError && /message to react not found|MESSAGE_ID_INVALID/i.test(error.description));
	}

	return true;
}

export class SpamProtectionBot {
	constructor(bot: Bot) {
		bot.on('message', async (ctx) => {
			if (
				ctx.chatId === parseInt(BOT_HOME_GROUP_CHAT_ID) &&
				ctx.message.text &&
				moreThanThreeWords(ctx.message.text)
			) {
				const user = ctx.message.from;
				const hash = createHash('sha256').update(ctx.message.text, 'utf8').digest('hex');

				const key = `orgaBot:${VERCEL_ENV}:message:${user.id}:${hash}`;
				const posted: PostedMessage = {
					messageId: ctx.message.message_id,
					threadId: ctx.message.message_thread_id
				};
				const created = await redis.set(key, posted, { nx: true, px: ms('4h') });

				if (!created) {
					// an original that was deleted (for example to repost it in the right topic) is no duplicate; older entries
					// only hold the topic and cannot be checked
					const original = await redis.get<PostedMessage | number | null>(key);
					if (
						typeof original === 'object' &&
						original?.messageId &&
						!(await exists(bot, ctx.chatId, original.messageId))
					) {
						await redis.set(key, posted, { px: ms('4h') });
						return;
					}

					await ctx.reply(
						`Hi ${user.first_name}, your message has been automatically deleted by spam protection.\n\nKindly avoid sending the same message multiple times or posting it across different chat topics. This helps keep conversations clear, organized and relevant. Thank you.`,
						{
							message_thread_id: ctx.message.message_thread_id,
							ephemeral_message_parameters: {
								receiver_user_id: user.id
							}
						}
					);

					await ctx.deleteMessage();
				}
			}
		});
	}
}
