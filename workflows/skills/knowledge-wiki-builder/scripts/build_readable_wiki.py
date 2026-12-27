#!/usr/bin/env python3
"""Build a human-readable Wiki write plan from MCP read-back data. Never opens a Vault."""
from pathlib import Path, PurePosixPath
import argparse, hashlib, json, re

ROOT='03_Knowledge/Wiki'
ARTIFACT_ID = re.compile(r'art_[A-Za-z0-9][A-Za-z0-9_-]{0,127}')
CHINESE = re.compile(r'[㐀-鿿]')
ROLES={'user':'用户','assistant':'AI'}
KINDS={'thinking_dossier':('会话档案','会话档案'),'knowledge_item':('概念','概念条目'),'knowledge_context':('主题','主题页')}
LABELS={'user_original':'用户提出','assistant_proposed':'AI提出','jointly_derived':'共同推导','not_expressed':'未明确表态','confirmed':'已明确表达或认可','unclear':'态度未定','rejected':'已明确反对','must_keep':'重点保留','follow_up':'后续追问','retracted':'已撤回','active':'有效','agree':'赞同','Annotation':'批注','annotation_id':'批注标识','message_id':'消息标识','source_ids':'来源标识','source_attribution':'观点归属','content_path':'笔记路径','supersedes_artifact_id':'前一快照','derived_from':'来源于','related_to':'主题相关','thinking_dossier':'思想档案','knowledge_context':'主题页','knowledge_item':'概念条目','complete_as_visible':'可见内容采集完整','not_supported':'未支持','partial':'不完整'}

def digest(s):return hashlib.sha256(s.encode('utf-8')).hexdigest()
def safe_title(title):
    title=re.sub(r'^(思想档案|主题Wiki|知识条目|知识上下文)[｜|：:]\s*','',title).strip()
    title=re.sub(r'[<>:"/\\|?*\x00-\x1f]','－',title).strip(' .')
    title=re.sub(r'\s+',' ',title)[:64].rstrip(' .')
    if not title or title in {'.','..'}:raise ValueError('Empty or unsafe title')
    if re.fullmatch(r'(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])',title,re.I):title='笔记－'+title
    return title
def validate_root(root):
    if root!=ROOT:raise ValueError('Only the dedicated readable Wiki namespace is supported')
def make_plan(data):
    root=data.get('root',ROOT);validate_root(root)
    records=data['records'];existing=data.get('existing_map',{});date=data.get('updated_date','')
    if len({r['artifact_id'] for r in records})!=len(records):raise ValueError('Duplicate Artifact ID')
    mapping={};occupied={}
    for r in records:
        if r.get('content_truncated'):raise ValueError('Truncated source: '+r['artifact_id'])
        aid=r['artifact_id'];home=r.get('key')=='home' or r['title'].startswith('Knowledge Home｜')
        title=r.get('readable_title') or (('知识主页｜'+r['title'].split('｜',1)[1]) if home and '｜' in r['title'] else ('知识主页' if home else safe_title(r['title'])))
        folder,kind=('', '知识主页') if home else KINDS[r['artifact_type']]
        basename='知识主页' if home else safe_title(title)
        base=f'{root}/'+(folder+'/' if folder else '')+basename
        path=existing.get(aid,{}).get('path',base+'.md')
        pp=PurePosixPath(path)
        if not path.startswith(root+'/') or '..' in pp.parts or not path.endswith('.md') or '\\' in path:raise ValueError('Unsafe existing mapping')
        if not CHINESE.search(pp.stem) or re.search(r'art_[A-Za-z0-9_-]+', pp.stem):
            raise ValueError('Choose a descriptive Chinese readable_title for '+aid)
        n=2
        while path.casefold() in occupied:
            if aid in existing:raise ValueError('Existing readable paths collide')
            path=base+f'（{n}）.md';n+=1
        occupied[path.casefold()]=aid
        mapping[aid]={'artifact_id':aid,'title':title,'kind':kind,'path':path,'source_path':r.get('revision_path') or r.get('content_path'),'source_version':r['version'],'source_content_hash':r['content_hash']}
    labels={aid:m['title'] for aid,m in mapping.items()}
    for r in records:
        for sid in r.get('source_ids',[]):
            if sid.startswith('art_') and sid not in labels:labels[sid]='其他来源笔记（见机器追溯记录）'
    for c in data.get('conversations',[]):
        title=c['conversation']['title'];labels[c['conversation']['conversation_id']]='会话《'+title+'》'
        for i,m in enumerate(c.get('messages',[]),1):labels[m['message_id']]=f'《{title}》消息{i}·'+ROLES.get(m['role'],m['role'])
        for i,a in enumerate(c.get('annotations',[]),1):labels[a['annotation_id']]=f'《{title}》批注{i}·'+LABELS.get(a['annotation_type'],a['annotation_type'])
    target_paths = {m['path'][:-3]: m for m in mapping.values()}
    for record in records:
        legacy_path = record.get('content_path') or ''
        if legacy_path.endswith('.md'):
            target_paths[legacy_path[:-3]] = mapping[record['artifact_id']]
    legacy_folders = {'02_Thinking_Dossiers', '03_Knowledge/Topics', '03_Knowledge/Projects'}

    def resolve_link(raw):
        if raw in target_paths:
            return target_paths[raw]
        path = PurePosixPath(raw)
        if ARTIFACT_ID.fullmatch(path.name) and (str(path.parent) == '.' or str(path.parent) in legacy_folders):
            return mapping.get(path.name)
        return None
    def humanize(body):
        def link(match):
            raw=match.group(1).split('|',1)[0].replace('\\|','|');raw=raw[:-3] if raw.endswith('.md') else raw
            m=resolve_link(raw)
            if m is None:raise ValueError('Unverified link target: '+raw)
            line_start=body.rfind('\n',0,match.start())+1
            separator='\\|' if body[line_start:match.start()].lstrip().startswith('|') else '|'
            return '[['+m['path'][:-3]+separator+m['title']+']]'
        body=re.sub(r'\[\[([^\]]+)\]\]',link,body)
        # IDs remain in canonical MCP records and projection metadata, not in reader-facing prose.
        body=re.sub(r'(?:art|conv|ann|msg)_[A-Za-z0-9_-]+',lambda m:labels.get(m.group(), '未命名来源（见机器追溯记录）'),body)
        body=re.sub(r'task_[A-Za-z0-9_-]+','本轮整理任务',body)
        for a,b in LABELS.items():body=re.sub(r'(?<![A-Za-z_])'+re.escape(a)+r'(?![A-Za-z_])',b,body)
        headings={'## Navigate the knowledge network':'## 笔记导航','## Relationship map':'## 关系说明','## Unresolved / not materialized':'## 尚未链接的内容','## Provenance':'## 来源','## Obsidian Graph View':'## 图谱说明','## Related notes':'## 关联笔记','### Thinking Dossiers':'### 思想档案','### Knowledge Items':'### 概念条目','### Topic Contexts':'### 主题页','All listed nodes have verified Markdown paths.':'所列笔记路径均已核验。','This page uses verified Obsidian internal links. Graph View displays note nodes and link edges; relation semantics remain in the relationship table above.':'本页使用已核验的内部链接。图谱呈现笔记连接，关系含义请查看正文关系表。'}
        for a,b in headings.items():body=body.replace(a,b)
        body=body.replace('| Source | Relation | Target | Rationale |','| 来源笔记 | 关系 | 目标笔记 | 关联理由 |')
        body=re.sub(r'(?<![A-Za-z_])note(?![A-Za-z_])','备注',body)
        body=re.sub(r'(?<![A-Za-z_])Revision(?![A-Za-z_])','归档版本',body)
        return body
    pages=[]
    def l(aid):return '[['+mapping[aid]['path'][:-3]+'|'+mapping[aid]['title']+']]'
    home_record=next((r for r in records if mapping[r['artifact_id']]['kind']=='知识主页'),None)
    for r in records:
        m=mapping[r['artifact_id']];aid=r['artifact_id'];body=humanize(r['content'])
        body=re.sub(r'^# [^\n]+', '# '+m['title'],body,count=1)
        # Large source-control sections remain available, collapsed by default.
        body=re.sub(r'(?ms)^## 9\. 来源与完整性说明\n(.*?)(?=^## |\Z)',lambda x:'## 9. 来源与完整性说明\n\n> [!info]- 展开查看来源与完整性\n'+''.join('> '+line+'\n' for line in x.group(1).strip().splitlines())+'\n',body)
        if m['kind']=='知识主页':
            topics=[a for a in records if mapping[a['artifact_id']]['kind']=='主题页'];items=[a for a in records if mapping[a['artifact_id']]['kind']=='概念条目'];dossiers=[a for a in records if mapping[a['artifact_id']]['kind']=='会话档案']
            body='# '+m['title']+'\n\n'+data.get('home_intro','从主题页进入概念与来源档案，查看论证与尚未解决的问题。')+'\n\n## 主题入口\n\n'
            descriptions=[data.get('topic_summaries',{}).get(a['artifact_id'],'查看概念、证据与开放问题。') for a in topics]
            for i,a in enumerate(topics):body+=f'- **{l(a["artifact_id"])}**\n  '+(descriptions[i] if i<len(descriptions) else '查看概念、证据与开放问题。')+'\n'
            body+='\n## 概念卡片\n\n'+'\n'.join('- '+l(a['artifact_id']) for a in items)+'\n\n## 来源会话档案\n\n'+'\n'.join('- '+l(a['artifact_id']) for a in dossiers)
            body+='\n\n## 这些主题怎样相连\n\n'+'\n'.join('- '+x for x in data.get('home_connections',['主题间关联请查看各主题页的关系说明。']))
            body+='\n\n这是阅读上的关联，不自动构成逻辑证明。观点由谁提出、你是否认可，均在条目与档案中单独注明。\n\n## 继续追问\n\n'+'\n'.join('- '+x for x in data.get('open_questions',['在各主题页查看尚未解决的问题。']))
            body+='\n\n## 阅读与图谱\n\n点击中文笔记名即可跳转。查看本页的局部关系图，或在全局图谱中筛选 `path:\"'+root+'\"`，即可聚焦这层中文笔记。机器归档和旧快照保留在来源层。\n\n> [!info]- 来源与整理边界\n> '+data.get('scope_summary','完整来源标识、版本和观点归属保留在原始机器档案中；本页不新增事实认证。')+'\n'
        elif home_record:
            body+='\n\n---\n返回 '+l(home_record['artifact_id'])+'\n'
        meta={'kind':'readable_wiki','title':m['title'],'aliases':[m['title']],'类型':m['kind'],'source_artifact_id':aid,'source_artifact_version':r['version'],'source_content_hash':r['content_hash'],'tags':['中文知识库',m['kind']]}
        front='---\n'+'\n'.join(k+': '+json.dumps(v,ensure_ascii=False) for k,v in meta.items())+'\n---\n\n'
        text=front+body.strip()+'\n';m['projection_sha256']=digest(text)
        pages.append({'artifact_id':aid,'path':m['path'],'title':m['title'],'content':text,'expected_previous_sha256':existing.get(aid,{}).get('projection_sha256')})
    paths={p['path'][:-3] for p in pages};edges=set()
    for p in pages:
        for match in re.finditer(r'\[\[([^\\\]|]+)(?:\\?\|[^\]]*)?\]\]',p['content']):
            if match.group(1) not in paths:raise ValueError('Dangling readable Wiki target '+match.group(1))
            edges.add((p['path'],match.group(1)+'.md'))
        body=p['content'].split('\n---\n',1)[1]
        if re.search(r'(?:art|conv|ann|msg)_[A-Za-z0-9_-]+',body):raise ValueError('Raw ID remains in reader-facing body')
    canvas=None
    groups=data.get('topic_groups',[])
    if groups and home_record:
        cn=[];ce=[]
        def card(aid,x,y,summary):
            if aid not in mapping:raise ValueError('Canvas target not verified')
            m=mapping[aid];nid='note-'+aid
            cn.append({'id':nid,'type':'text','x':x,'y':y,'width':500,'height':220,'text':'# '+m['title']+'\n\n'+summary+'\n\n'+l(aid)})
            return nid
        hid=card(home_record['artifact_id'],650,-400,data.get('home_intro','从主题入口查看概念与来源档案。'))
        for i,g in enumerate(groups):
            x=i*650;color=str(i%6+1)
            cn.append({'id':'group-'+str(i),'type':'group','x':x-25,'y':-25,'width':550,'height':1150,'label':mapping[g['topic']]['title'],'color':color})
            tid=card(g['topic'],x,0,g.get('summary','阅读主题、概念与开放问题。'))
            did=card(g['dossier'],x,300,'保留问题、论证过程、观点归属与批注，供回看来源。')
            ce.append({'id':'home-topic-'+str(i),'fromNode':hid,'fromSide':'bottom','toNode':tid,'toSide':'top','label':'主题','color':color})
            ce.append({'id':'topic-source-'+str(i),'fromNode':tid,'fromSide':'bottom','toNode':did,'toSide':'top','label':'来源档案','color':color})
            previous=did
            for j,aid in enumerate(g['items']):
                iid=card(aid,x,600+j*300,'概念条目：查看命题、适用边界和证据。')
                ce.append({'id':f'concept-{i}-{j}','fromNode':previous,'fromSide':'bottom','toNode':iid,'toSide':'top','label':'提炼' if j==0 else '相关概念','color':color});previous=iid
        canvas={'path':root+'/知识导航图.canvas','content':json.dumps({'nodes':cn,'edges':ce},ensure_ascii=False,indent=2)}
        hp=next(p for p in pages if p['artifact_id']==home_record['artifact_id'])
        hp['content']+='\n## 可视化导航\n\n[打开中文知识导航图](知识导航图.canvas)\n'
        mapping[home_record['artifact_id']]['projection_sha256']=digest(hp['content'])
    return {'schema_version':1,'root':root,'updated_date':date,'pages':pages,'mapping':mapping,'canvas':canvas,'edges':[{'source':a,'target':b} for a,b in sorted(edges)],'graph_filter':'path:"'+root+'"','canonical_artifacts_unchanged':True}

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('manifest',type=Path);ap.add_argument('--output',type=Path,required=True);a=ap.parse_args()
    plan=make_plan(json.loads(a.manifest.read_text(encoding='utf-8')));a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(plan,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'pages':len(plan['pages']),'edges':len(plan['edges']),'output':str(a.output)},ensure_ascii=False))
if __name__=='__main__':main()
