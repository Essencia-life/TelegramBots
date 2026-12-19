<script lang="ts">
	import { resolve } from '$app/paths';
	import weeklyJobs from '$lib/client/orga/config/weekly-jobs';
	import quiz from '$lib/client/orga/config/quiz';
	import { onMount } from 'svelte';
	import type { PageProps } from './$types';

	const { data }: PageProps = $props();

	onMount(async () => {
		const { init } = await import('@sveltia/cms');

		void init({
			config: {
				backend: {
					name: 'github',
					repo: 'Essencia-life/TelegramBots',
					branch: 'main',
					base_url: `https://${data.baseUrl}`,
					auth_endpoint: resolve('/orga/admin/auth'),
					commit_messages: {
						create: 'feat({{collection}}): created “{{slug}}”',
						update: 'feat({{collection}}): updated “{{slug}}”',
						delete: 'feat({{collection}}): deleted “{{slug}}”',
						uploadMedia: 'feat({{collection}}): uploaded “{{path}}”',
						deleteMedia: 'feat({{collection}}): deleted “{{path}}”'
					}
				},
				load_config_file: false,
				media_folder: 'src/lib/assets',
				public_folder: '',
				collections: [
					{
						name: 'configuration',
						label: 'Configuration',
						format: 'json',
						editor: {
							preview: false
						},
						files: [weeklyJobs, quiz]
					}
				]
			}
		});
	});
</script>
