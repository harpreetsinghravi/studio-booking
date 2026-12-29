package com.example.studiobooking.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.stereotype.Component;

/**
 * Says at every start whether the jobs are on, so that an operator who switched them off (or on) can see that it took.
 * Judged by whether {@link JobsConfig} is there, not by the variable.
 */
@Component
class JobsStatus implements SmartInitializingSingleton {

    private static final Logger log = LoggerFactory.getLogger(JobsStatus.class);

    private final ObjectProvider<JobsConfig> jobs;

    JobsStatus(ObjectProvider<JobsConfig> jobs) {
        this.jobs = jobs;
    }

    @Override
    public void afterSingletonsInstantiated() {
        if (jobs.getIfAvailable() != null) {
            log.info("jobs enabled=true");
        } else {
            log.warn("jobs enabled=false: no email is sent, no waitlist closes and the daily retention run does not"
                    + " run (APP_JOBS_ENABLED)");
        }
    }
}
