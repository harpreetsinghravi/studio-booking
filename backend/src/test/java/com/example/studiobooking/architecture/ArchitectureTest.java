package com.example.studiobooking.architecture;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noFields;
import static com.tngtech.archunit.library.GeneralCodingRules.NO_CLASSES_SHOULD_USE_JAVA_UTIL_LOGGING;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import jakarta.persistence.Entity;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.repository.Repository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.RestController;

/** Layer rules (spring-expertise architecture.md §2). Module boundaries: ModularityTest. */
@AnalyzeClasses(packages = "com.example.studiobooking", importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitectureTest {

    @ArchTest
    static final ArchRule controllersDontTouchPersistence = noClasses()
            .that()
            .areAnnotatedWith(RestController.class)
            .should()
            .dependOnClassesThat()
            .areAssignableTo(Repository.class)
            .orShould()
            .dependOnClassesThat()
            .areAnnotatedWith(Entity.class)
            .because("controllers call services and exchange DTO records only");

    @ArchTest
    static final ArchRule entitiesArePackagePrivate = classes()
            .that()
            .areAnnotatedWith(Entity.class)
            .should()
            .notBePublic()
            .because("entities never leave their feature: other features use its service API and DTO records");

    @ArchTest
    static final ArchRule repositoriesArePackagePrivate = classes()
            .that()
            .areAssignableTo(Repository.class)
            .and()
            .resideOutsideOfPackage("org.springframework..")
            .should()
            .notBePublic()
            .because("only the feature's own services may use its repositories");

    @ArchTest
    static final ArchRule noTransactionsOnControllers = noClasses()
            .that()
            .areAnnotatedWith(RestController.class)
            .should()
            .beAnnotatedWith(Transactional.class)
            .andShould()
            .dependOnClassesThat()
            .areAnnotatedWith(Transactional.class)
            .allowEmptyShould(true);

    @ArchTest
    static final ArchRule servicesDontUseServletApi = noClasses()
            .that()
            .areAnnotatedWith(Service.class)
            .should()
            .dependOnClassesThat()
            .resideInAPackage("jakarta.servlet..");

    @ArchTest
    static final ArchRule commonIsFeatureIndependent = noClasses()
            .that()
            .resideInAPackage("com.example.studiobooking.common..")
            .should()
            .dependOnClassesThat()
            .resideInAnyPackage(
                    "com.example.studiobooking.accounts..",
                    "com.example.studiobooking.auth..",
                    "com.example.studiobooking.booking..",
                    "com.example.studiobooking.classes..",
                    "com.example.studiobooking.staff..",
                    "com.example.studiobooking.studio..",
                    "com.example.studiobooking.notifications..",
                    "com.example.studiobooking.config..");

    /**
     * Seat-changing code lives in booking (architecture §3). The classes module's own commands lock their class
     * too, and hold the port's no-op.
     */
    @ArchTest
    static final ArchRule onlyBookingAndClassesLockSeats = noClasses()
            .that()
            .resideOutsideOfPackages("com.example.studiobooking.booking..", "com.example.studiobooking.classes..")
            .should()
            .dependOnClassesThat()
            .haveFullyQualifiedName("com.example.studiobooking.classes.ClassLocks")
            .orShould()
            .dependOnClassesThat()
            .haveFullyQualifiedName("com.example.studiobooking.classes.ClassSeatHooks");

    @ArchTest
    static final ArchRule noFieldInjection =
            noFields().should().beAnnotatedWith(Autowired.class).because("use constructor injection");

    @ArchTest
    static final ArchRule timeComesFromTheClock = noClasses()
            .should()
            .callMethod(Instant.class, "now")
            .orShould()
            .callMethod(LocalDateTime.class, "now")
            .orShould()
            .callMethod(LocalDate.class, "now")
            .orShould()
            .callMethod(OffsetDateTime.class, "now")
            .because("inject java.time.Clock so tests can fix time");

    @ArchTest
    static final ArchRule noLegacyDates = noClasses()
            .should()
            .dependOnClassesThat()
            .haveFullyQualifiedName("java.util.Date")
            .orShould()
            .dependOnClassesThat()
            .haveFullyQualifiedName("java.util.Calendar");

    @ArchTest
    static final ArchRule noJavaUtilLogging = NO_CLASSES_SHOULD_USE_JAVA_UTIL_LOGGING;
}
