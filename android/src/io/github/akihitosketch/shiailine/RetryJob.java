package io.github.akihitosketch.shiailine;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** 電波がなくて送れなかった文を、つながったときに送り直す。 */
public class RetryJob extends JobService {
    @Override public boolean onStartJob(final JobParameters p) {
        new Thread(new Runnable() { @Override public void run() { boolean ok = Push.flush(RetryJob.this); Post.flush(RetryJob.this); if (!ok) Post.later(RetryJob.this); jobFinished(p, false); } }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }
}
