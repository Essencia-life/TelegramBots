import type { CollectionFile } from '@sveltia/cms';

// lengths are Telegram's quiz poll limits
export default {
	name: 'quiz',
	file: 'src/lib/client/orga/config/quiz.json',
	label: 'Quiz',
	fields: [
		{
			name: 'questions',
			label: 'Questions',
			label_singular: 'Question',
			widget: 'list',
			collapsed: true,
			min: 1,
			summary: '{{question}}',
			fields: [
				{ name: 'question', label: 'Question', maxlength: 300 },
				{
					name: 'options',
					label: 'Answers',
					label_singular: 'Answer',
					widget: 'list',
					min: 2,
					max: 10,
					field: { name: 'option', label: 'Answer', maxlength: 100 }
				},
				{
					name: 'correct_option_id',
					label: 'Correct answer',
					hint: 'Position of the correct answer, counted from 0: 0 = first, 1 = second, …',
					widget: 'number',
					value_type: 'int',
					min: 0,
					max: 9
				},
				{
					name: 'explanation',
					label: 'Explanation',
					hint: 'Shown after answering',
					widget: 'text',
					maxlength: 200
				}
			]
		}
	]
} satisfies CollectionFile;
