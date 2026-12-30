package cn.mayne.sunmao.asset;

import cn.mayne.sunmao.problem.Problem;
import java.util.*;
import java.util.function.Function;
import cn.mayne.sunmao.asset.AssetMapper.File;
import static cn.mayne.sunmao.asset.AssetCode.*;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static cn.mayne.sunmao.problem.Problem.require;

/** A request-scoped list of immutable objects. No database handle is retained across volume I/O. */
public final class AssetStorage {
    private final LocalVolume primary;
    private final LocalVolume secondary;
    public AssetStorage(LocalVolume primary, LocalVolume secondary) {
        this.primary=primary;
        this.secondary=secondary;
        require(secondary==null || primary!=null && primary.distinct(secondary), STORAGE_UNAVAILABLE);
    }
    public boolean enabled() { return primary!=null; }
    public boolean replicated() { return secondary!=null; }
    public String secondaryId() { return secondary==null ? null : secondary.id(); }
    public String primaryId() {
        require(primary!=null,STORAGE_UNAVAILABLE);
        return primary.id();
    }

    enum Mode { READ, SEARCH, STAGE, CHECK_PRIMARY, COPY, CHECK_SECONDARY }
    record Job(List<File> files, Mode mode, boolean backup, String input) {}
    record Result(Map<String,String> text, LocalVolume volume, Problem error) {}
    public final class Batch implements Runnable {
        private final Set<Job> pending=new LinkedHashSet<>();
        private final Map<Job,Result> results=new HashMap<>();
        private final Set<LocalVolume> checked=new HashSet<>();
        private final Map<Job,Function<Map<String,String>,Map<String,String>>> processors=new HashMap<>();
        private boolean complete;
        final String fileRef=UUID.randomUUID().toString();

        boolean ready() { return complete; }
        // The immutable file list is also the recheck key in the second transaction.
        Map<String,String> process(List<File> files,boolean backup,Function<Map<String,String>,Map<String,String>> reader) {
            if (!complete) processors.put(new Job(List.copyOf(files),Mode.READ,backup,null),reader);
            return load(files,Mode.READ,backup,null);
        }
        Map<String,String> load(List<File> files,Mode mode,boolean backup,String input) {
            var job=new Job(List.copyOf(files),mode,backup,input);
            if (!complete) {
                pending.add(job);
                return Map.of();
            }
            var result=results.get(job);
            require(result!=null,VERSION_CHANGED);
            if (result.error()!=null) throw result.error();
            if (!checked.contains(result.volume())) {
                result.volume().check();
                checked.add(result.volume());
            }
            return result.text();
        }
        public void confirmWrites() {
            if (results.keySet().stream().anyMatch(j->j.mode()==Mode.STAGE || j.mode()==Mode.CHECK_PRIMARY || j.mode()==Mode.COPY))
                primary.check();
            if (results.keySet().stream().anyMatch(j->j.mode()==Mode.COPY)) secondary.check();
        }
        @Override public void run() {
            pending.forEach(job->{
                try {
                    if (job.mode()==Mode.STAGE && results.values().stream().anyMatch(r->r.error()!=null)) return;
                    Result result=perform(job);
                    var processor=processors.get(job);
                    if (processor!=null) result=new Result(processor.apply(result.text()),result.volume(),null);
                    // Do not retain the entire visible catalog of source texts while scanning.
                    if (job.mode()==Mode.SEARCH) {
                        boolean hit=!job.input().isEmpty() && result.text().entrySet().stream().anyMatch(
                            e->e.getKey().toLowerCase(Locale.ROOT).contains(job.input())
                            || e.getValue().toLowerCase(Locale.ROOT).contains(job.input()));
                        result=new Result(hit ? Map.of("match","true") : Map.of(),result.volume(),null);
                    }
                    results.put(job,result);
                }
                catch (Problem p) { results.put(job,new Result(null,null,p)); }
            });
            complete=true;
        }
    }
    private Result perform(Job job) {
        if (job.mode()==Mode.CHECK_SECONDARY) return secondary(job,null);
        Result main;
        try {
            var text=new LinkedHashMap<String,String>();
            for (var f:job.files()) {
                require(primaryId().equals(f.volume()),STORAGE_UNAVAILABLE);
                text.put(f.path(),primary.access(f,job.mode()==Mode.STAGE ? job.input() : null));
            }
            main=new Result(text,primary,null);
        } catch (Problem e) {
            if ((job.mode()==Mode.READ || job.mode()==Mode.SEARCH) && job.backup()) return secondary(job,null);
            throw e;
        }
        return job.mode()==Mode.COPY ? secondary(job,main.text()) : main;
    }
    private Result secondary(Job job,Map<String,String> input) {
        require(secondary!=null,LOCATION_UNKNOWN);
        try {
            var text=new LinkedHashMap<String,String>();
            for (var f:job.files())
                text.put(f.path(),secondary.access(f,input==null ? null : input.get(f.path())));
            if (input!=null) primary.check();
            return new Result(text,secondary,null);
        } catch (Problem e) { throw new Problem(LOCATION_UNKNOWN); }
    }
}
