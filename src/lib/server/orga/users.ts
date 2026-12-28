import { redis } from '$lib/server/redis';
import { VERCEL_ENV } from '$env/static/private';

export interface TelegramUser {
	id?: number;
	first_name: string;
	last_name?: string;
	username?: string;
	/** Telegram member tag shown in the chat */
	tag?: string;
	/** Unix seconds. The user is removed from the chat shortly after; unset/null keeps them forever. */
	expire_date?: number | null;
	/** Unix seconds. When admins were told about the upcoming removal; nobody is removed before that. */
	admins_notified_at?: number;
	/** Unix seconds. When the user last got a job in the week plan. */
	last_signup_at?: number;
}

export const storageKeyPrefix = `orgaBot:${VERCEL_ENV}:member:`;

class Users {
	async getAll() {
		const keys = await this.scan(storageKeyPrefix);
		if (keys.length === 0) {
			return [];
		}

		const users = await redis.json.mget<TelegramUser[][]>(keys, '$');
		return users.map((u) => u?.[0]).filter(Boolean);
	}

	async getUser(id: number) {
		const [user] = (await redis.json.get<TelegramUser[]>(storageKeyPrefix + id, '$')) ?? [];
		return user ?? null;
	}

	async addUser({ id, first_name, last_name, username, tag, expire_date }: TelegramUser) {
		return redis.json.set(
			storageKeyPrefix + id,
			'$',
			JSON.stringify({ id, first_name, last_name, username, tag, expire_date })
		);
	}

	/** Takes over name and tag changes and keeps all other fields. Returns false for a user who is not stored. */
	async updateProfile({ id, first_name, last_name = '', username = '', tag = '' }: TelegramUser) {
		const stored = await this.getUser(id!);
		if (!stored) return false;

		const profile = { first_name, last_name, username, tag };
		const changed = Object.entries(profile).some(
			([field, value]) => (stored[field as keyof typeof profile] ?? '') !== value
		);
		if (changed) await redis.json.merge(storageKeyPrefix + id, '$', profile);
		return true;
	}

	async setField(
		id: number,
		field: 'expire_date' | 'admins_notified_at' | 'last_signup_at',
		value: unknown
	) {
		return redis.json.set(storageKeyPrefix + id, `$.${field}`, JSON.stringify(value));
	}

	async removeUser({ id }: TelegramUser) {
		return redis.json.del(storageKeyPrefix + id);
	}

	private async scan(prefix: string) {
		let cursor = 0;
		const keys: string[] = [];

		do {
			const [nextCursor, batch] = await redis.scan(cursor, {
				match: prefix + '*',
				count: 500
			});

			cursor = Number(nextCursor);
			keys.push(...batch);
		} while (cursor !== 0);

		return keys;
	}
}

export default new Users();
