import type { Topic } from '../shared/wire.ts'
export const standardTopics: Topic[] = ['scene', 'ontology', 'data_api', 'engineering', 'quality', 'delivery']
export const standardDraft = (id: string, index: number) => 'standard-' + index + '-' + id
