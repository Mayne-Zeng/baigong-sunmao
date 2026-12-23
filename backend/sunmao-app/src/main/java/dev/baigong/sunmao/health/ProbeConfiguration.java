package dev.baigong.sunmao.health;

import java.sql.SQLException;
import java.util.Arrays;

import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import redis.clients.jedis.DefaultJedisClientConfig;
import redis.clients.jedis.Jedis;
import redis.clients.jedis.exceptions.JedisException;

@Configuration(proxyBeanMethods = false)
class ProbeConfiguration {
    @Bean
    DependencyProbe dependencyProbe(Environment environment) {
        // Only a single, explicitly selected local profile can use the developer ports.
        if (!Arrays.equals(environment.getActiveProfiles(), new String[]{"local"})) {
            return () -> DependencyProbe.State.UNCONFIGURED;
        }
        String pgSecret = environment.getRequiredProperty("SUNMAO_PG_PASSWORD");
        String redisSecret = environment.getRequiredProperty("SUNMAO_REDIS_PASSWORD");
        if (pgSecret.isBlank() || redisSecret.isBlank()) {
            throw new IllegalStateException("Local dependency credentials are missing");
        }
        var postgres = new PGSimpleDataSource();
        postgres.setServerNames(new String[]{"127.0.0.1"});
        postgres.setPortNumbers(new int[]{15432});
        postgres.setDatabaseName("sunmao_dev");
        postgres.setUser("sunmao_dev");
        postgres.setPassword(pgSecret);
        postgres.setConnectTimeout(2);
        postgres.setSocketTimeout(2);
        postgres.setLoginTimeout(3);
        var redis = DefaultJedisClientConfig.builder()
                .connectionTimeoutMillis(1000).socketTimeoutMillis(1000).password(redisSecret).build();
        return () -> {
            try (var connection = postgres.getConnection();
                 var statement = connection.createStatement()) {
                connection.setReadOnly(true);
                statement.setQueryTimeout(1);
                try (var result = statement.executeQuery("SELECT 1")) {
                    if (!result.next() || result.getInt(1) != 1) {
                        return DependencyProbe.State.DOWN;
                    }
                }
            } catch (SQLException unavailable) {
                return DependencyProbe.State.DOWN;
            }
            try (var client = new Jedis("127.0.0.1", 16379, redis)) {
                return "PONG".equals(client.ping()) ? DependencyProbe.State.UP : DependencyProbe.State.DOWN;
            } catch (JedisException unavailable) {
                return DependencyProbe.State.DOWN;
            }
        };
    }
}
