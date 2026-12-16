import { InlineKeyboard, type Bot } from 'grammy';
import users, { type TelegramUser } from '../users';
import { takeInvite } from '../invites';
import { BOT_HOME_GROUP_CHAT_ID } from '$env/static/private';
import { isChatAdmin } from './planMode';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const mention = (u: TelegramUser) =>
	`<a href="tg://user?id=${u.id}">${escapeHtml([u.first_name, u.last_name].filter(Boolean).join(' '))}</a>` +
	(u.username ? ` (@${u.username})` : '');

export class UsersBot {
	constructor(private bot: Bot) {
		bot.on('chat_member', async (ctx) => {
			console.log(ctx.chatMember);

			if (ctx.chatMember.chat.id === parseInt(BOT_HOME_GROUP_CHAT_ID)) {
				const member = ctx.chatMember.new_chat_member;

				if (member.status === 'member' && !member.user.is_bot) {
					const { from, invite_link } = ctx.chatMember;
					// Whoever added the user directly, otherwise the creator of the link they used.
					const inviter = from.id !== member.user.id ? from : invite_link?.creator;
					await this.join(member.user, invite_link?.invite_link, inviter?.id);
				} else if (member.status === 'left' || member.status === 'kicked') {
					await users.removeUser(ctx.chatMember.old_chat_member.user);
				}
			}
		});

		bot.callbackQuery(/^keep_member:(\d+)$/, async (ctx) => {
			if (!(await isChatAdmin(this.bot, ctx.from.id))) {
				return ctx.answerCallbackQuery({ text: 'Only chat admins can do this.', show_alert: true });
			}

			const user = await users.getUser(Number((ctx.match as RegExpMatchArray)[1]));
			if (!user) {
				await ctx.editMessageReplyMarkup().catch(() => {});
				return ctx.answerCallbackQuery({ text: 'This member is not in the chat anymore.', show_alert: true });
			}

			await users.setField(user.id!, 'expire_date', null);
			await ctx
				.editMessageText(`✅ ${mention(user)} stays in the chat. Cancelled by ${mention(ctx.from)}.`, {
					parse_mode: 'HTML'
				})
				.catch(() => {});
			return ctx.answerCallbackQuery({ text: 'Removal cancelled.' });
		});
	}

	/** Tells every admin of the home group in private that `user` will be removed, with a button to cancel. */
	async warnAdmins(user: TelegramUser, removeAt: number) {
		const date = new Date(removeAt * 1000).toISOString().slice(0, 10);
		const admins = await this.bot.api.getChatAdministrators(BOT_HOME_GROUP_CHAT_ID);

		for (const { user: admin } of admins) {
			if (admin.is_bot) continue;
			try {
				// Only reaches admins who started a private chat with the bot.
				await this.bot.api.sendMessage(
					admin.id,
					`⏳ ${mention(user)} will be removed from the chat automatically on ${date}, because their access has expired.`,
					{
						parse_mode: 'HTML',
						reply_markup: new InlineKeyboard().text('Cancel removal', `keep_member:${user.id}`)
					}
				);
			} catch (err) {
				console.error('Could not warn admin', admin.id, err);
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
