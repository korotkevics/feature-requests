package ch.korotkevics.featurerequests;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class FeatureRequestsApplication {
    public static void main(String[] args) {
        SpringApplication.run(FeatureRequestsApplication.class, args);
    }
}
