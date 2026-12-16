import { error, type RequestHandler } from '@sveltejs/kit';
import { BOT_HOME_GROUP_CHAT_ID } from '$env/static/private';
import { bot, usersBot } from '$lib/server/orga/bot';
import users, { type TelegramUser } from '$lib/server/orga/users';

const DAY = 24 * 60 * 60;
const GRACE_DAYS = 14;
const WARN_DAYS = 3;

/**
 * Removes users from the chat GRACE_DAYS after their expire_date, without banning them.
 * WARN_DAYS before that, chat admins get a private message with a button to cancel the removal.
 */
export const GET: RequestHandler = async () => {
	const now = Date.now() / 1000;

	try {
		const expiring = (await users.getAll()).filter((u) => u.expire_date);

		// Removal happens GRACE_DAYS after expire_date, but never less than WARN_DAYS after the admins were told.
		const removeAt = (u: TelegramUser) =>
			Math.max(u.expire_date! + GRACE_DAYS * DAY, (u.admins_notified_at ?? now) + WARN_DAYS * DAY);

		for (const user of expiring) {
			if (user.admins_notified_at || user.expire_date! + GRACE_DAYS * DAY > now + WARN_DAYS * DAY) continue;
			try {
				await usersBot.warnAdmins(user, removeAt(user));
				await users.setField(user.id!, 'admins_notified_at', now);
			} catch (err) {
				console.error('Could not warn admins about', user.id, err);
			}
		}

		// An hour of slack, so the daily cron run exactly WARN_DAYS later is not missed by a few seconds.
		const due = expiring.filter((u) => u.admins_notified_at && removeAt(u) < now + 60 * 60);

		const removed: TelegramUser[] = [];
		for (const user of due) {
			try {
				// Unban on a current member kicks them but leaves them free to rejoin.
				await bot.api.unbanChatMember(BOT_HOME_GROUP_CHAT_ID, user.id!);
				await users.removeUser(user);
				removed.push(user);
			} catch (err) {
				console.error('Could not remove user', user.id, err);
			}
		}

		await usersBot.reportRemoved(removed);
	} catch (err) {
		console.error(err);
		return error(500);
	}

	return new Response(null, { status: 204 });
};
