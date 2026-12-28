import { InlineKeyboard, type Bot } from 'grammy';
import type { ChatMember } from 'grammy/types';
import users, { type TelegramUser } from '../users';
import { takeInvite } from '../invites';
import { BOT_HOME_GROUP_CHAT_ID } from '$env/static/private';
import { isChatAdmin } from './planMode';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const mention = (u: TelegramUser) =>
	`<a href="tg://user?id=${u.id}">${escapeHtml([u.first_name, u.last_name].filter(Boolean).join(' '))}</a>` +
	(u.username ? ` (@${u.username})` : '');

// t.me/c links take the supergroup id without its -100 prefix.
const homeChat = `<a href="https://t.me/c/${BOT_HOME_GROUP_CHAT_ID.replace(/^-100/, '')}">the Essência home group</a>`;

const isInChat = (member: ChatMember) =>
	member.status === 'restricted' ? member.is_member : member.status !== 'left' && member.status !== 'kicked';

/** Admins have a custom title in place of a tag. */
const tagOf = (member: ChatMember) =>
	'tag' in member ? member.tag : 'custom_title' in member ? member.custom_title : undefined;

export class UsersBot {
	constructor(private bot: Bot) {
		bot.on('chat_member', async (ctx) => {
			console.log(ctx.chatMember);

			if (ctx.chatMember.chat.id === parseInt(BOT_HOME_GROUP_CHAT_ID)) {
				const { old_chat_member: old, new_chat_member: member } = ctx.chatMember;

				if (!isInChat(member)) {
					await users.removeUser(member.user);
				} else if (member.user.is_bot) {
					return;
				} else if (isInChat(old)) {
					// Tag or status change: joining again would drop the expiry date.
					const user = { ...member.user, tag: tagOf(member) };
					if (!(await users.updateProfile(user))) await users.addUser(user);
				} else {
					const { from, invite_link } = ctx.chatMember;
					// Whoever added the user directly, otherwise the creator of the link they used.
					const inviter = from.id !== member.user.id ? from : invite_link?.creator;
					await this.join(member.user, invite_link?.invite_link, inviter?.id);
				}
			}
		});

		// Telegram sends no chat_member update for a new name, but every message carries the current name and tag.
		// Service messages (joined, pinned, …) come without the tag and are left out.
		bot.on(['message:text', 'message:file'], async (ctx, next) => {
			const { from, sender_chat, sender_tag } = ctx.message;
			if (ctx.chatId === parseInt(BOT_HOME_GROUP_CHAT_ID) && !from.is_bot && !sender_chat) {
				await users
					.updateProfile({ ...from, tag: sender_tag })
					.catch((err) => console.error('Could not update member', from.id, err));
			}
			return next();
		});

		bot.callbackQuery(/^keep_member:(\d+)$/, async (ctx) => {
			if (!(await isChatAdmin(this.bot, ctx.from.id))) {
				return ctx.answerCallbackQuery({ text: 'Only chat admins can do this.', show_alert: true });
			}

			// The button is done once pressed, whatever the outcome.
			await ctx.editMessageReplyMarkup().catch(() => {});
			const user = await users.getUser(Number((ctx.match as RegExpMatchArray)[1]));
			if (!user) {
				return ctx.answerCallbackQuery({ text: 'This member is not in the chat anymore.', show_alert: true });
			}

			if (!user.expire_date) {
				return ctx.answerCallbackQuery({ text: 'The removal was already cancelled.' });
			}

			await ctx.answerCallbackQuery();
			// The hashtag carries the member through the force reply, like the job details prompt in weekPlan.
			const name = [user.first_name, user.last_name].filter(Boolean).join(' ');
			await ctx.reply(`Why should ${name} stay? Reply with the reason to cancel the removal.\n\n#keep_${user.id}`, {
				reply_markup: { force_reply: true }
			});
		});

		bot.on('message:text', async (ctx, next) => {
			const prompt = ctx.message.reply_to_message;
			const [, id] = (prompt?.from?.id === ctx.me.id && prompt.text?.match(/#keep_(\d+)$/)) || [];
			if (!id || ctx.chat.type !== 'private') return next();
			if (!(await isChatAdmin(this.bot, ctx.from.id))) return;

			const user = await users.getUser(Number(id));
			if (!user) return ctx.reply('This member is not in the chat anymore.');
			if (!user.expire_date) return ctx.reply('The removal was already cancelled.');

			await users.setField(user.id!, 'expire_date', null);
			await ctx.react('👍');
			await this.messageAdmins(
				`✅ ${mention(user)} stays in ${homeChat}. Removal cancelled by ${mention(ctx.from)}:\n\n<blockquote>${escapeHtml(ctx.message.text)}</blockquote>`
			);
		});
	}

	/** Tells every admin of the home group in private that `user` will be removed, with a button to cancel. */
	async warnAdmins(user: TelegramUser, removeAt: number) {
		const label = new Date(removeAt * 1000).toLocaleDateString('en-GB', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			timeZone: 'Europe/Lisbon'
		});
		// tg-time lets Telegram show the date in each admin's own locale.
		const date = `<tg-time unix="${Math.floor(removeAt)}">${label}</tg-time>`;
		await this.messageAdmins(
			`⏳ ${mention(user)} will be removed from ${homeChat} automatically on ${date}, because their access has expired.`,
			new InlineKeyboard().text('Cancel removal', `keep_member:${user.id}`)
		);
	}

	/** Summary for the admins of the members a cron run removed. */
	async reportRemoved(removed: TelegramUser[]) {
		if (removed.length === 0) return;
		await this.messageAdmins(
			`👋 Removed from ${homeChat} because their access expired:\n\n${removed.map((u) => `• ${mention(u)}`).join('\n')}`
		);
	}

	private async messageAdmins(text: string, reply_markup?: InlineKeyboard) {
		const admins = await this.bot.api.getChatAdministrators(BOT_HOME_GROUP_CHAT_ID);

		for (const { user: admin } of admins) {
			if (admin.is_bot) continue;
			try {
				// Only reaches admins who started a private chat with the bot.
				await this.bot.api.sendMessage(admin.id, text, { parse_mode: 'HTML', reply_markup });
			} catch (err) {
				console.error('Could not message admin', admin.id, err);
			}
		}
	}

	private async join(user: TelegramUser, link?: string, inviterId?: number) {
		const invite = link ? await takeInvite(link) : null;
		if (!invite) {
			// Someone added by a member with an expiry date leaves together with that member.
			const inviter = inviterId ? await users.getUser(inviterId) : null;
			await users.addUser({ ...user, expire_date: inviter?.expire_date });
			return;
		}

		await users.addUser({ ...user, ...invite });

		try {
			// Needs the admin right can_manage_tags.
			await this.bot.api.setChatMemberTag(BOT_HOME_GROUP_CHAT_ID, user.id!, invite.tag);
		} catch (err) {
			console.error('Failed to tag invited member', err);
		}
	}
}
