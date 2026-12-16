import { error, type RequestHandler } from '@sveltejs/kit';
import { BOT_HOME_GROUP_CHAT_ID } from '$env/static/private';
import { bot, usersBot } from '$lib/server/orga/bot';
import users from '$lib/server/orga/users';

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

		for (const user of expiring) {
			if (user.removal_at || user.expire_date! + GRACE_DAYS * DAY > now + WARN_DAYS * DAY) continue;
			// Users already overdue still get the full warning period.
			const removeAt = Math.max(user.expire_date! + GRACE_DAYS * DAY, now + WARN_DAYS * DAY);
			try {
				await usersBot.warnAdmins(user, removeAt);
				await users.setField(user.id!, 'removal_at', removeAt);
			} catch (err) {
				console.error('Could not warn admins about', user.id, err);
			}
		}

		const due = expiring.filter((u) => u.removal_at && u.removal_at < now);

		for (const user of due) {
			try {
				// Unban on a current member kicks them but leaves them free to rejoin.
				await bot.api.unbanChatMember(BOT_HOME_GROUP_CHAT_ID, user.id!);
				await users.removeUser(user);
			} catch (err) {
				console.error('Could not remove user', user.id, err);
			}
		}
	} catch (err) {
		console.error(err);
		return error(500);
	}

	return new Response(null, { status: 204 });
};
