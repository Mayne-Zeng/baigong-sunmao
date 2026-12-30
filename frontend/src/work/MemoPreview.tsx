import { MarkdownBody } from '@/components/ui/markdown'

export default function MemoPreview({text}:{text:string}){
  return <MarkdownBody memo text={text}/>
}
