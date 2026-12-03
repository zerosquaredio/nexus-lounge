# syntax=docker/dockerfile:1
#
#  AwakeMUD CE for a board, built from an unmodified pinned commit
#  (mud.sh passes a clean export of it as the build context).
#
#  The game's database password is compiled into the binary (its
#  mysql_config.cpp), so this image is built on the server that runs it and
#  never pushed anywhere. The password comes in as a build secret.

FROM ubuntu:24.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
        clang g++ make \
        libmysqlclient-dev libsodium-dev libcurl4-openssl-dev zlib1g-dev \
        libnsl-dev libcrypt-dev \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
#  No GitHub integration: empty settings, as the project's own Docker setup
#  does. The house list starts from its template, as its README says.
RUN printf '%s\n' 'const char *github_issues_url = "";' \
        'const char *github_authentication = "";' > src/github_config.cpp \
    && cp lib/etc/houses.template lib/etc/houses
#  The staff contact address the game shows (login screen, frozen and
#  banned messages, its policy, MSSP), in place of its placeholder.
#  mud.sh checks it looks like an address.
ARG STAFF_EMAIL=""
RUN if [ -n "$STAFF_EMAIL" ]; then \
        sed -i "s|<insert_staff_email_here>|$STAFF_EMAIL|" src/config.hpp \
        && grep -qF "\"$STAFF_EMAIL\"" src/config.hpp; \
    fi
#  Mode 0 is the project's "mainport" build: no sanitisers, no debug or
#  builder-port settings. The OS flags are the project's Docker ones.
RUN --mount=type=secret,id=mysql_password,required=true \
    pw=$(cat /run/secrets/mysql_password) \
    && printf 'const char *mysql_host = "%s";\nconst char *mysql_password = "%s";\nconst char *mysql_user = "AwakeMUD";\nconst char *mysql_db = "AwakeMUD";\n' \
        test2mud-db "$pw" > src/mysql_config.cpp \
    && make -C src -j2 CXX=clang++ DEPLOYMENT_MODE=0 USE_FSAN=0 \
        JUST_FUCK_ME_UP_WITH_WARNINGS=0 \
        OS_CPPFLAGS="-Dlinux -DNO_CLS -DUSE_MYSQL_8" \
    && rm -f src/mysql_config.cpp src/mysql_config.o src/mysql_config.d

FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends \
        libmysqlclient21 libsodium23 libcurl4t64 zlib1g libnsl2 libcrypt1 \
        tzdata ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 10000 awake \
    && useradd -u 10000 -g awake -d /app -M -s /usr/sbin/nologin awake
#  The game clock expects Pacific time.
ENV TZ=America/Los_Angeles
WORKDIR /app
COPY --from=build /app/bin/awake bin/awake
#  The game writes only under lib/ (player houses, storage, vehicles, its
#  own etc/ files). mud.sh mounts a volume there, which Docker fills from
#  this copy the first time.
COPY --from=build --chown=awake:awake /app/lib lib
COPY --from=build /app/LICENSE.txt /app/README.md ./
USER awake
EXPOSE 4000
CMD ["bin/awake", "4000"]
