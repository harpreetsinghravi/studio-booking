package com.example.studiobooking.common.web;

import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import tools.jackson.databind.cfg.CoercionAction;
import tools.jackson.databind.cfg.CoercionInputShape;
import tools.jackson.databind.type.LogicalType;

/**
 * A string in the contract is a JSON string: without this, {@code "title": true} is stored as the text "true".
 * {@code MapperFeature.ALLOW_COERCION_OF_SCALARS} (application.yaml) covers only number, boolean and date targets,
 * so text needs its own coercion rule.
 */
@Configuration(proxyBeanMethods = false)
class StrictTextCoercionConfig {

    @Bean
    JsonMapperBuilderCustomizer strictTextCoercion() {
        return builder -> builder.withCoercionConfig(
                LogicalType.Textual,
                text -> text.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
                        .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
                        .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail));
    }
}
