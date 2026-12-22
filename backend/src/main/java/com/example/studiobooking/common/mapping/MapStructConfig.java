package com.example.studiobooking.common.mapping;

import org.mapstruct.MapperConfig;
import org.mapstruct.MappingConstants;
import org.mapstruct.ReportingPolicy;

/**
 * Shared MapStruct settings: Spring beans, and a compile error for any unmapped target property.
 * Every mapper declares {@code @Mapper(config = MapStructConfig.class)}.
 */
@MapperConfig(componentModel = MappingConstants.ComponentModel.SPRING, unmappedTargetPolicy = ReportingPolicy.ERROR)
public interface MapStructConfig {}
