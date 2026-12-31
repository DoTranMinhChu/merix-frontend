import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const methodology = defineCollection({
    loader: glob({ pattern: '*.md', base: './src/content/methodology' }),
    schema: z.object({
        title: z.string(),
        description: z.string(),
        heading: z.string(),
        lede: z.string(),
    }),
});

export const collections = { methodology };
