package cn.mayne.sunmao.asset;

import cn.mayne.sunmao.problem.Problem;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import java.util.regex.Pattern;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.util.*;
import java.util.zip.ZipInputStream;

import static cn.mayne.sunmao.asset.AssetCode.FILE_REJECTED;
import static cn.mayne.sunmao.identity.WorkspaceTransaction.reference;
import static cn.mayne.sunmao.problem.Problem.require;

/** No parsing of customer code. Paths are logical names, never local storage locations. */
final class LibraryContent {
    static final JsonMapper JSON=JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build();
    private static final int LIMIT=12*1024*1024;
    private static final Set<String> TEXT=Set.of(
            "txt","md","mdx","markdown","html","htm","xml","svg","json","jsonl","yaml","yml",
            "sql","csv","tsv","mermaid","mmd","puml","css","js","ts","jsx","tsx","java","py",
            "go","sh","toml","ini","conf","properties","rs","c","h","cpp","tsql","proto","log");
    static final Map<String,String> TYPES=Map.ofEntries(
            Map.entry("01.01",""),
            Map.entry("01.02","标准名 定义"),
            Map.entry("01.03","对象 定义"),
            Map.entry("01.04","问题 结论"),
            Map.entry("02.01","表名 字段名"),
            Map.entry("02.02","代码 名称"),
            Map.entry("02.03","源字段 目标字段"),
            Map.entry("02.04","对象 条件 预期"),
            Map.entry("03.01",""),
            Map.entry("03.02",""),
            Map.entry("03.03","规则编号 条件 动作"),
            Map.entry("03.04","页面 状态"),
            Map.entry("03.05",""),
            Map.entry("03.06","事件键 载荷"),
            Map.entry("03.07","指标 目标值 环境"),
            Map.entry("04.01",""),
            Map.entry("04.02",""),
            Map.entry("04.03",""),
            Map.entry("04.04",""),
            Map.entry("04.05",""),
            Map.entry("05.01","条款 触发点 检查方法"),
            Map.entry("05.02",""),
            Map.entry("05.03",""),
            Map.entry("05.04","角色 职责 人工接管"),
            Map.entry("05.05","场景 指令"),
            Map.entry("05.06","步骤 动作"),
            Map.entry("05.07","场景 知识范围 缺证处理"),
            Map.entry("05.08","服务 工具 操作用途"),
            Map.entry("05.09","能力要求 输出结构"),
            Map.entry("06.01","名称 入口"),
            Map.entry("06.02","服务 工具 参数签名"),
            Map.entry("06.03","组件 接口"),
            Map.entry("06.04","目录 初始化入口"),
            Map.entry("07.01","场景 操作步骤 预期结果"),
            Map.entry("07.02",""),
            Map.entry("07.03","样本 事件序列"),
            Map.entry("07.04","任务 输入 参考结果"),
            Map.entry("07.05","判据 判断方法"),
            Map.entry("07.06","场景 负载模型 断言"),
            Map.entry("08.01","仓库 完整提交号"),
            Map.entry("08.02","源码固定点 工具链 构建步骤"),
            Map.entry("08.03","制品 版本 摘要"),
            Map.entry("08.04","组件 版本 对应制品"),
            Map.entry("09.01","环境 版本范围 核查步骤"),
            Map.entry("09.02","参数 适用条件"),
            Map.entry("09.03","来源版本 目标版本 执行顺序"),
            Map.entry("09.04","阶段 动作 健康检查"),
            Map.entry("09.05","来源版本 目标版本 回退条件"),
            Map.entry("09.06","信号 告警条件 处置"),
            Map.entry("09.07",""));

    private static final Map<String,Set<String>> COLUMNS=Map.ofEntries(
            Map.entry("01.02",Set.of("标准名","定义","别名","范围","来源","地方名称","语义差异")),
            Map.entry("01.03",Set.of("对象","定义","属性","关系","目标对象","分类","角色","状态","事件","动作","语义约束")),
            Map.entry("01.04",Set.of("问题","结论","案例类型","背景","处理","范围","核实状态","证据","附件")),
            Map.entry("02.01",Set.of("表名","字段名","实体","含义","类型","主键","非空","唯一","默认值","枚举","外键","逻辑关系","索引","方言")),
            Map.entry("02.02",Set.of("代码","名称","业务含义","范围","状态","替代值")),
            Map.entry("02.03",Set.of("源字段","目标字段","源对象","目标对象","方向","源类型","目标类型","枚举","转换条件","转换说明","默认值","差异","核实状态")),
            Map.entry("02.04",Set.of("对象","条件","预期","检查范围","统计时点","例外","脚本")),
            Map.entry("03.03",Set.of("规则编号","条件","动作","触发对象","优先级","禁止项","例外","未命中处理","依据")),
            Map.entry("03.04",Set.of("页面","状态","角色","入口","字段","可见操作","跳转","反馈","键盘","恢复","原型")),
            Map.entry("03.06",Set.of("事件键","载荷","生产者","消费者","顺序","去重","补偿","版本兼容","样例")),
            Map.entry("03.07",Set.of("指标","目标值","环境","范围","负载","定义","统计窗口","单位","计算方法","例外")),
            Map.entry("05.01",Set.of("条款","触发点","检查方法","适用工程","必须项","禁止项","例外","反例","纠正办法","用途")),
            Map.entry("05.04",Set.of("角色","职责","人工接管","用途","目标","可用知识","工具","权限要求","停止条件")),
            Map.entry("05.05",Set.of("场景","指令","用途","输入变量","示例","默认值","输出格式","缺失信息处理")),
            Map.entry("05.06",Set.of("步骤","动作","用途","输入","输出","角色","依赖","分支","暂停","重试","人工确认")),
            Map.entry("05.07",Set.of("场景","知识范围","缺证处理","用途","来源优先级","筛选","检索","引用格式","示例")),
            Map.entry("05.08",Set.of("服务","工具","操作用途","用途","服务版本","资源范围","参数映射","确认点","限制")),
            Map.entry("05.09",Set.of("能力要求","输出结构","用途","上下文上限","参数模板","校验","降级条件","示例")),
            Map.entry("06.01",Set.of("名称","入口","输入","输出","依赖","错误","兼容","副作用","样例")),
            Map.entry("06.02",Set.of("服务","工具","参数签名","服务版本","资源","提示模板","输出","权限要求","示例")),
            Map.entry("06.03",Set.of("组件","接口","平台","扩展点","依赖","样例","兼容矩阵","限制")),
            Map.entry("06.04",Set.of("目录","初始化入口","变量","模板","样例","生成内容","保留项","升级办法","校验规则")),
            Map.entry("07.01",Set.of("场景","操作步骤","预期结果","前置条件","角色","输入","禁止结果","判定依据","覆盖能力")),
            Map.entry("07.03",Set.of("样本","事件序列","脱敏依据","初始状态","预期关联","边界","模拟服务")),
            Map.entry("07.04",Set.of("任务","输入","参考结果","范围","依据","反例","停止条件")),
            Map.entry("07.05",Set.of("判据","判断方法","类型","权重","阈值","异常","复核办法","正例","反例","脚本")),
            Map.entry("07.06",Set.of("场景","负载模型","断言","时限","故障","采集方法","采集窗口","恢复步骤")),
            Map.entry("08.01",Set.of("仓库","完整提交号","模块路径","分支或标签","读取范围")),
            Map.entry("08.02",Set.of("源码固定点","工具链","构建步骤","依赖锁","输出约定","环境条件")),
            Map.entry("08.03",Set.of("制品","版本","摘要","平台","构建来源","依赖","取用方式")),
            Map.entry("08.04",Set.of("组件","版本","对应制品","依赖链","许可证","来源")),
            Map.entry("09.01",Set.of("环境","版本范围","核查步骤","外围服务","容量前提","必要权限","责任分工","受影响能力")),
            Map.entry("09.02",Set.of("参数","适用条件","默认值","扩展点","禁改项","验证方法","模板")),
            Map.entry("09.03",Set.of("来源版本","目标版本","执行顺序","数据映射","批次","前置条件","核对","失败恢复","重入条件","脚本")),
            Map.entry("09.04",Set.of("阶段","动作","健康检查","制品清单","拓扑","依赖","顺序","切换","停止条件","责任角色")),
            Map.entry("09.05",Set.of("来源版本","目标版本","回退条件","兼容路径","影响项","备份要求","回退基线","恢复方法","复测清单")),
            Map.entry("09.06",Set.of("信号","告警条件","处置","影响","检查入口","升级","恢复确认","日志样例")));

    static String value(Map<?,?> m,String key,int limit) {
        require(m.get(key) instanceof String s && s.length()<=limit && s.indexOf(0)<0
                && StandardCharsets.UTF_8.newEncoder().canEncode(s),FILE_REJECTED);
        return (String)m.get(key);
    }
    static List<?> list(Object input,int limit) {
        require(input instanceof List<?> values && values.size()<=limit,FILE_REJECTED);
        return (List<?>)input;
    }
    static Map<?,?> object(Object input, String... keys) {
        require(input instanceof Map<?,?> m && m.keySet().equals(Set.of(keys)),FILE_REJECTED);
        return (Map<?,?>)input;
    }
    static String path(String name) {
        String[] parts=name.split("/",-1);
        require(name.length()<=360 && parts.length<=20 && !name.matches(".*[\\\\:*?\"<>|].*")
                && name.chars().noneMatch(Character::isISOControl),FILE_REJECTED);
        for (String part:parts) require(!part.isBlank() && !part.equals(".") && !part.equals("..")
                && part.equals(part.strip()) && !part.endsWith("."),FILE_REJECTED);
        return name;
    }
    private static String norm(String name) {
        return Normalizer.normalize(path(name),Normalizer.Form.NFC).toLowerCase(Locale.ROOT);
    }
    private static void checkHierarchy(Set<String> names) {
        for (String name:names)
            for (int i=name.indexOf('/');i>=0;i=name.indexOf('/',i+1))
                require(!names.contains(name.substring(0,i)),FILE_REJECTED);
    }

    static String sha(byte[] data) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data)); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    static byte[] decode(String base64) {
        require(base64.length()<=16*1024*1024,FILE_REJECTED);
        try {
            var bytes=Base64.getDecoder().decode(base64);
            require(Base64.getEncoder().encodeToString(bytes).equals(base64),FILE_REJECTED);
            return bytes;
        } catch (IllegalArgumentException e) { throw new Problem(FILE_REJECTED); }
    }
    static boolean text(String name,byte[] bytes) {
        var filename=name.substring(name.lastIndexOf('/')+1).toLowerCase(Locale.ROOT);
        if (!TEXT.contains(filename.substring(filename.lastIndexOf('.')+1))
                && !Set.of("dockerfile","makefile","readme").contains(filename)) return false;
        String value=new String(bytes,StandardCharsets.UTF_8);
        return value.chars().noneMatch(c->c<32 && c!=9 && c!=10 && c!=13)
                && Arrays.equals(value.getBytes(StandardCharsets.UTF_8),bytes);
    }

    private static int u16(byte[] data,int i) {
        require(i>=0 && i+1<data.length,FILE_REJECTED);
        return (data[i]&255) | (data[i+1]&255)<<8;
    }
    private static int u32(byte[] data,int i) { return u16(data,i) | u16(data,i+2)<<16; }

    /** A small regular-file archive. Check both indexes before returning any bytes. */
    static Map<String,byte[]> unpack(byte[] bytes) { return unpack(bytes,LIMIT); }
    private static Map<String,byte[]> unpack(byte[] bytes,long budget) {
        int end=bytes.length-22;
        while (end>=0 && end>=bytes.length-65557 && u32(bytes,end)!=0x06054b50) end--;
        require(end>=0 && end>=bytes.length-65557 && end+22+u16(bytes,end+20)==bytes.length
                && u32(bytes,end+4)==0,FILE_REJECTED);
        int n=u16(bytes,end+10), offset=u32(bytes,end+16);
        require(n>0 && n<=200 && n==u16(bytes,end+8) && offset>=0 && offset<=end,FILE_REJECTED);
        var declared=new HashMap<String,Integer>();
        long size=0;
        for (int i=0;i<n;i++) {
            require(offset+46<=end && u32(bytes,offset)==0x02014b50 && (u16(bytes,offset+8)&1)==0,FILE_REJECTED);
            int mode=(u16(bytes,offset+40)&0xf000);
            require(mode==0 || mode==0x8000 || mode==0x4000,FILE_REJECTED);
            int length=u16(bytes,offset+28), count=u32(bytes,offset+24);
            require(count>=0 && (size+=count)<=budget && offset+46+length<=end,FILE_REJECTED);
            String path=new String(bytes,offset+46,length,StandardCharsets.UTF_8);
            require(declared.put(path,count)==null,FILE_REJECTED);
            offset+=46+length+u16(bytes,offset+30)+u16(bytes,offset+32);
        }
        require(offset==end,FILE_REJECTED);
        var result=new LinkedHashMap<String,byte[]>();
        var names=new HashSet<String>();
        try (var zip=new ZipInputStream(new ByteArrayInputStream(bytes))) {
            for (var item=zip.getNextEntry();item!=null;item=zip.getNextEntry()) {
                String name=item.getName();
                Integer count=declared.remove(name);
                require(count!=null,FILE_REJECTED);
                var raw=zip.readNBytes(count+1);
                require(raw.length==count,FILE_REJECTED);
                if (item.isDirectory()) {
                    path(name.substring(0,name.length()-1));
                    require(count==0,FILE_REJECTED);
                } else {
                    require(names.add(norm(name)) && names.size()<=100,FILE_REJECTED);
                    result.put(name,raw);
                }
            }
        } catch (IOException | IllegalArgumentException ex) { throw new Problem(FILE_REJECTED); }
        require(!result.isEmpty() && declared.isEmpty(),FILE_REJECTED);
        checkHierarchy(names);
        return result;
    }

    static Set<String> references(Map<?,?> content) {
        require(Integer.valueOf(1).equals(content.get("schema")),FILE_REJECTED);
        Set<String> ids=new TreeSet<>();
        for (var f:list(content.get("files"),100)) {
            var file=object(f,"path","kind","body","source","member");
            String id=value(file,"source",36);
            if (!id.isEmpty()) ids.add(reference(id));
        }
        for (var i:list(content.get("imports"),100)) {
            var source=object(i,"source","mapping");
            require(!value(source,"mapping",65536).isBlank(),FILE_REJECTED);
            ids.add(reference(value(source,"source",36)));
        }
        require(ids.size()<=100,FILE_REJECTED);
        return ids;
    }

    static void check(String type,Map<?,?> content,Map<String,LibraryMapper.Source> sources,
                      Map<String,String> raw,boolean publish) {
        var names=new HashSet<String>();
        // Check archive membership once per source. Retain only the kind of each entry.
        long remaining=LIMIT;
        int members=0;
        var archives=new HashMap<String,Map<String,Boolean>>();
        String skillText=null;
        String entry=value(content,"entry",360);
        boolean found=false;
        var ids=new HashSet<String>();
        for (var f:list(content.get("files"),100)) {
            var file=object(f,"path","kind","body","source","member");
            String name=value(file,"path",360), kind=value(file,"kind",8), body=value(file,"body",LocalVolume.MAX);
            require(names.add(norm(name)),FILE_REJECTED);
            boolean main=name.equals(entry);
            found|=main;
            String source=value(file,"source",36),member=value(file,"member",360);
            if (!source.isEmpty()) {
                var info=sources.get(source);
                require(info!=null && ids.add(source+"/"+member),FILE_REJECTED);
                String encoded=raw.get(source);
                boolean editable;
                if (member.isEmpty()) {
                    // Upload name belongs to the immutable source. Replacement keeps the logical path.
                    editable=text(info.path(),decode(encoded));
                } else {
                    require(name.equals(member) && info.path().toLowerCase(Locale.ROOT).endsWith(".zip"),FILE_REJECTED);
                    if (!archives.containsKey(source)) {
                        var entries=new HashMap<String,Boolean>();
                        for (var part:unpack(decode(encoded),remaining).entrySet()) {
                            require(++members<=100,FILE_REJECTED);
                            remaining-=part.getValue().length;
                            entries.put(part.getKey(),text(part.getKey(),part.getValue()));
                        }
                        archives.put(source,entries);
                    }
                    require(archives.get(source).containsKey(member),FILE_REJECTED);
                    editable=archives.get(source).get(member);
                }
                require(kind.equals(editable?"text":"binary"),FILE_REJECTED);
            } else require(member.isEmpty() && (kind.equals("text") || kind.equals("typed") && main),FILE_REJECTED);
            if (kind.equals("binary")) require(body.isEmpty(),FILE_REJECTED);
            else {
                require(text(name,body.getBytes(StandardCharsets.UTF_8)),FILE_REJECTED);
                if (publish && main) require(!body.isBlank(),FILE_REJECTED);
                if (kind.equals("typed")) validateRows(type,body,publish);
            }
            if (publish && main && type.equals("05.03")) {
                require(name.substring(name.lastIndexOf('/')+1).equals("SKILL.md") && !kind.equals("binary"),FILE_REJECTED);
                skillText=body;
            }
            if (publish && main && kind.equals("text")) {
                String lower=name.toLowerCase(Locale.ROOT);
                if (type.equals("03.02") && (lower.endsWith(".mmd") || lower.endsWith(".mermaid")))
                    validateText(type,body);
                if (type.equals("03.05") && (lower.endsWith(".yaml") || lower.endsWith(".yml") || lower.endsWith(".json")))
                    validateApi(body);
            }
            if (publish && main && !kind.equals("typed"))
                require(!type.equals("08.01") && (!source.isEmpty() || TYPES.get(type).isEmpty()),FILE_REJECTED);
        }
        require(found,FILE_REJECTED);
        checkHierarchy(names);
        if (skillText!=null) checkSkill(skillText,entry,names);
    }

    private static Map<?,?> yaml(String content) {
        require(content.getBytes(StandardCharsets.UTF_8).length<=1024*1024,FILE_REJECTED);
        var options=new LoaderOptions();
        options.setAllowDuplicateKeys(false);
        options.setMaxAliasesForCollections(0);
        options.setNestingDepthLimit(48);
        try {
            Object root=new Yaml(new SafeConstructor(options)).load(content);
            if (root instanceof Map<?,?> map) return map;
        } catch (RuntimeException ex) { throw new Problem(FILE_REJECTED); }
        throw new Problem(FILE_REJECTED);
    }

    private static final Pattern SKILL_FILE=Pattern.compile("\\]\\(\\s*<?([^\\s)>]+)>?");
    private static void checkSkill(String body,String entry,Set<String> names) {
        String normalized=body.replace("\r\n","\n");
        int end=normalized.indexOf("\n---\n",4);
        require(normalized.startsWith("---\n") && end>4 && !normalized.substring(end+5).isBlank(),FILE_REJECTED);
        var header=yaml(normalized.substring(4,end));
        require(value(header,"name",64).matches("[a-z0-9]+(-[a-z0-9]+)*")
                && !value(header,"description",LocalVolume.MAX).isBlank(),FILE_REJECTED);
        String root=entry.substring(0,entry.lastIndexOf('/')+1);
        require(root.indexOf('/')==root.length()-1
                && names.stream().allMatch(n->n.startsWith(root.toLowerCase(Locale.ROOT))),FILE_REJECTED);
        var refs=SKILL_FILE.matcher(normalized.substring(end+5));
        while (refs.find()) {
            String ref=refs.group(1).split("[#?]",-1)[0];
            if (ref.isEmpty() || ref.matches("(?i)[a-z]+:.*")) continue;
            require(names.contains(norm(root+ref.replaceFirst("^\\./",""))),FILE_REJECTED);
        }
    }

    private static final Map<String,String> DEFAULTS=Map.ofEntries(
            Map.entry("01.01","## 适用对象\n\n## 业务说明\n\n## 生效范围\n\n## 来源"),
            Map.entry("03.01","## 目标\n\n## 角色\n\n## 场景\n\n## 办理流程\n\n## 异常与恢复\n\n## 地方边界\n\n## 验收条件\n\n## 关联资产"),
            Map.entry("03.02","flowchart LR"),
            Map.entry("03.05","openapi: 3.0.3\ninfo:\n  title: \n  version: \npaths:"),
            Map.entry("04.01","## 系统边界\n\n## 上下游\n\n## 模块职责\n\n## 数据流向\n\n## 技术选型"),
            Map.entry("04.02","## 模块接口\n\n## 调用时序\n\n## 存储方案\n\n## 事务边界\n\n## 故障处理\n\n## 一致性保障"),
            Map.entry("04.03","## 问题\n\n## 备选方案\n\n## 决定\n\n## 理由\n\n## 影响\n\n## 替代关系"),
            Map.entry("04.04","## 部署拓扑\n\n## 数据流向\n\n## 容量假设\n\n## 可用性\n\n## 降级\n\n## 故障隔离"),
            Map.entry("04.05","## 共用核心\n\n## 扩展点\n\n## 稳定接口\n\n## 允许变化\n\n## 禁止修改\n\n## 兼容策略"),
            Map.entry("05.02","## 适用任务\n\n## 触发匹配\n\n## 必读上下文\n\n## 允许动作\n\n## 禁止动作\n\n## 停止条件\n\n## 交接"),
            Map.entry("05.03","---\nname: \ndescription: \n---\n\n## 适用范围\n\n## 输入\n\n## 步骤\n\n## 输出"),
            Map.entry("07.02","## 测试入口\n\n## 依赖环境\n\n## 脚本\n\n## 断言\n\n## 清理步骤\n\n## 报告格式"),
            Map.entry("09.07","## 面向角色\n\n## 适用版本\n\n## 操作步骤\n\n## 练习\n\n## 注意事项\n\n## 求助渠道"));
    private static final Pattern API_SOURCE=Pattern.compile(
            "(?m)\\A\\s*(?:[\\[{]|---|(?:openapi|swagger|paths)\\s*:)|^(?:openapi|swagger|paths)\\s*:");
    private static void validateText(String type,String body) {
        if (type.equals("03.02")) {
            var lines=body.lines().map(String::strip).filter(s->!s.isEmpty()&&!s.startsWith("%%")).toList();
            require(!lines.isEmpty() && lines.getFirst().matches("(?:(?:flowchart|graph)\\s+(?:TB|TD|BT|RL|LR)|stateDiagram(?:-v2)?|sequenceDiagram)\\s*;?"),FILE_REJECTED);
            int count=0;
            var separator=Pattern.compile("--?>>?|==>|-\\.->");
            for(String line:lines.subList(1,lines.size())){
                require(line.length()<=2000,FILE_REJECTED);
                var parts=separator.split(line,-1);
                if(parts.length==1) require(line.matches("(?:actor|participant)\\s+\\S+.*")||
                        line.matches("[\\p{L}\\p{N}_.-]+(?:\\[.*]|\\(.*\\)|\\{.*});?"),FILE_REJECTED);
                else {
                    count+=parts.length-1;
                    require(count<=300 && Arrays.stream(parts).noneMatch(String::isBlank),FILE_REJECTED);
                }
            }
            require(count>0,FILE_REJECTED);
        }
        if (type.equals("03.05") && API_SOURCE.matcher(body).find()) validateApi(body);
        require(!DEFAULTS.getOrDefault(type,"").equals(body.strip()),FILE_REJECTED);
    }
    private static void validateApi(String body) {
            Object paths=yaml(body).get("paths");
            require(paths instanceof Map<?,?> map && map.entrySet().stream().anyMatch(path->
                    path.getKey() instanceof String name && name.startsWith("/")
                    && path.getValue() instanceof Map<?,?> methods && methods.entrySet().stream().anyMatch(method->
                    method.getKey() instanceof String verb && verb.matches("get|post|put|delete|patch|head|options|trace")
                            && method.getValue() instanceof Map)),FILE_REJECTED);
    }
    private static void validateRows(String type,String body,boolean publish) {
        String fields=TYPES.get(type);
        if (fields.isEmpty()) {
            if (publish) validateText(type,body);
            return;
        }
        Object data;
        try { data=JSON.readValue(body,Object.class); }
        catch (RuntimeException e) { throw new Problem(FILE_REJECTED); }
        var rows=list(data,2000);
        require(!publish || !rows.isEmpty(),FILE_REJECTED);
        var unique=new HashSet<List<String>>();
        var definitions=new HashMap<String,String>();
        var targets=new HashSet<String>();
        List<String> keys=switch(type) {
            case "01.02" -> List.of("标准名","范围","地方名称");
            case "01.03" -> List.of("对象","关系","目标对象");
            case "02.01" -> List.of("表名","字段名");
            case "02.02" -> List.of("代码","范围");
            case "03.03" -> List.of("规则编号");
            default -> List.of();
        };
        for (var item:rows) {
            require(item instanceof Map<?,?>,FILE_REJECTED);
            var row=(Map<?,?>)item;
            require(COLUMNS.get(type).containsAll(row.keySet()) && row.values().stream().allMatch(String.class::isInstance),FILE_REJECTED);
            if (!publish) continue;
            for (String key:fields.split(" ")) require(!value(row,key,LocalVolume.MAX).isBlank(),FILE_REJECTED);
            if(!keys.isEmpty()) require(unique.add(keys.stream()
                    .map(k->Objects.toString(row.get(k),"").strip()).toList()),FILE_REJECTED);
            if (type.equals("01.03")) {
                String object=row.get("对象").toString().strip(),definition=row.get("定义").toString().strip();
                String existing=definitions.putIfAbsent(object,definition);
                require(existing==null || definition.equals(existing),FILE_REJECTED);
                String target=Objects.toString(row.get("目标对象"),"").strip();
                require(target.isEmpty()==Objects.toString(row.get("关系"),"").isBlank(),FILE_REJECTED);
                if (!target.isEmpty()) targets.add(target);
            }
            if(type.equals("03.03")) require(Objects.toString(row.get("优先级"),"").matches("[0-9]*"),FILE_REJECTED);
            if (type.equals("08.01")) require(value(row,"完整提交号",64).matches("(?i)[a-f0-9]{40}([a-f0-9]{24})?"),FILE_REJECTED);
            if (type.equals("08.03")) require(value(row,"摘要",71).matches("(?i)(sha256:)?[a-f0-9]{64}"),FILE_REJECTED);
        }
        require(definitions.keySet().containsAll(targets),FILE_REJECTED);
    }
}
