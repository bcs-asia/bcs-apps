# SPDX-License-Identifier: GPL-3.0-or-later
# bcs-cluster-guide: the navigation's turn card for BCS CLUSTER (main.cpp). The guidance reader and the card's
# drawing are waze-on-cluster's own sources (GPL-3.0-or-later, Robert Nisipeanu), compiled from a pinned checkout of
# robertnisipeanu/idrive-apps; nothing of them is copied into this repository.
#
#   make UPSTREAM=<idrive-apps checkout> host      build/host/bcs-cluster-guide with this machine's g++ (a check;
#                                                  it runs without SOME/IP: --example)
#   make UPSTREAM=<idrive-apps checkout> target    build/target/bcs-cluster-guide for the head unit, in the unit's
#                                                  toolchain image (cluster-render's docker/, Ubuntu 18.04, gcc 7.5),
#                                                  libvsomeip3 loaded at run time and checked not to be needed
#   make fetch                                     clones UPSTREAM_REPO at UPSTREAM_REF into build/upstream
UPSTREAM_REPO ?= https://github.com/robertnisipeanu/idrive-apps
UPSTREAM_REF  ?= 2cafdd61153b2b285aa34c2ba6c79347f2b53926
UPSTREAM      ?= build/upstream
WOC = $(UPSTREAM)/native/waze-on-cluster
CR  = $(UPSTREAM)/native/cluster-render
VERSION := $(shell sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' ../component.json)
IMAGE   = cluster-render-build:$(shell cksum < $(CR)/docker/Dockerfile | cut -d' ' -f1)

FLAGS = -std=c++14 -O2 -Wall -Wextra -DBCS_GUIDE_VERSION='"$(VERSION)"' -I$(WOC)/src -I$(CR)/src \
        -isystem $(CR)/dcsm/third_party/vsomeip/interface -pthread
# the vsomeip application's name is our own, so it never meets waze-on-cluster's "woc-guidance"
SRC = main.cpp build/gen/guidance_link.cpp $(WOC)/src/route_box.cpp $(WOC)/src/guidance_hook.cpp $(WOC)/src/turn_card.cpp \
      $(WOC)/src/card_font.cpp $(WOC)/src/card_font_data.cpp $(WOC)/src/card_pack.cpp $(CR)/src/log.cpp

.PHONY: fetch host target target-in-docker clean

fetch:
	@if [ ! -d $(UPSTREAM)/.git ]; then git init -q $(UPSTREAM) && git -C $(UPSTREAM) remote add origin $(UPSTREAM_REPO); fi
	git -C $(UPSTREAM) fetch -q --depth 1 origin $(UPSTREAM_REF)
	git -C $(UPSTREAM) checkout -q FETCH_HEAD

build/gen/guidance_link.cpp: $(WOC)/src/guidance_link.cpp
	mkdir -p $(@D)
	sed 's/"woc-guidance"/"bcs-cluster-guide"/' $< > $@
	grep -q '"bcs-cluster-guide"' $@

host: build/host/bcs-cluster-guide
build/host/bcs-cluster-guide: $(SRC)
	mkdir -p $(@D)
	$(CXX) $(FLAGS) -o $@ $(SRC) -ldl

target:
	docker image inspect $(IMAGE) >/dev/null 2>&1 || docker build --progress=plain --platform linux/amd64 -t $(IMAGE) $(CR)/docker
	docker run --rm --platform linux/amd64 --user "$$(id -u):$$(id -g)" -v "$(abspath ..):/w" -v "$(abspath $(UPSTREAM)):/up" -w /w/guide $(IMAGE) \
		make -s UPSTREAM=/up target-in-docker

target-in-docker: build/gen/guidance_link.cpp
	mkdir -p build/target
	g++ $(FLAGS) -Werror -Wl,-z,now -Wl,-z,relro -o build/target/bcs-cluster-guide $(SRC) -ldl
	strip build/target/bcs-cluster-guide
	@! readelf -dW build/target/bcs-cluster-guide | grep -i 'NEEDED.*vsomeip' || { echo "FAIL: needs libvsomeip3 at link time" >&2; exit 1; }
	python3 $(CR)/dcsm/tools/abi.py check build/target/bcs-cluster-guide $(CR)/dcsm/abi/libvsomeip3.so.3.symbols
	@echo "build/target/bcs-cluster-guide $(VERSION)"

clean:
	rm -rf build/host build/target build/gen
