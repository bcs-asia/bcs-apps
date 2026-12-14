# SPDX-License-Identifier: GPL-3.0-or-later
# bcs-cluster-guide: the navigation's turn card for BCS CLUSTER (main.cpp). The guidance reader and the card's
# drawing are bcs-cluster-map's own sources (this repository, from Robert Nisipeanu's waze-on-cluster, GPL).
#
#   make host      build/host/bcs-cluster-guide with this machine's g++ (a check; runs without SOME/IP: --example)
#   make target    build/target/bcs-cluster-guide for the head unit, in bcs-cluster-render's toolchain image
#                  (Ubuntu 18.04, gcc 7.5), libvsomeip3 loaded at run time and checked not to be needed
MAP = ../../bcs-cluster-map
CR  = ../../bcs-cluster-render
VERSION := $(shell sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' ../component.json)
IMAGE   = bcs-cluster-render-build:$(shell cksum < $(CR)/docker/Dockerfile | cut -d' ' -f1)

FLAGS = -std=c++14 -O2 -Wall -Wextra -DBCS_GUIDE_VERSION='"$(VERSION)"' -I$(MAP)/src -I$(CR)/src \
        -isystem $(CR)/dcsm/third_party/vsomeip/interface -pthread
# its own vsomeip name, so it never meets bcs-cluster-map's "woc-guidance"
SRC = main.cpp build/gen/guidance_link.cpp $(MAP)/src/route_box.cpp $(MAP)/src/guidance_hook.cpp $(MAP)/src/turn_card.cpp \
      $(MAP)/src/card_font.cpp $(MAP)/src/card_font_data.cpp $(MAP)/src/card_pack.cpp $(CR)/src/log.cpp

.PHONY: host target target-in-docker clean

build/gen/guidance_link.cpp: $(MAP)/src/guidance_link.cpp
	mkdir -p $(@D)
	sed 's/"woc-guidance"/"bcs-cluster-guide"/' $< > $@
	grep -q '"bcs-cluster-guide"' $@

host: build/host/bcs-cluster-guide
build/host/bcs-cluster-guide: $(SRC)
	mkdir -p $(@D)
	$(CXX) $(FLAGS) -o $@ $(SRC) -ldl

# the image and the mounts: the whole id7/native folder, so both trees are seen
target:
	docker image inspect $(IMAGE) >/dev/null 2>&1 || docker build --progress=plain --platform linux/amd64 -t $(IMAGE) $(CR)/docker
	docker run --rm --platform linux/amd64 --user "$$(id -u):$$(id -g)" -v "$(abspath ../..):/n" -w /n/bcs-cluster-d/guide $(IMAGE) \
		make -s target-in-docker

target-in-docker: build/gen/guidance_link.cpp
	mkdir -p build/target
	g++ $(FLAGS) -Werror -Wl,-z,now -Wl,-z,relro -o build/target/bcs-cluster-guide $(SRC) -ldl
	strip build/target/bcs-cluster-guide
	@! readelf -dW build/target/bcs-cluster-guide | grep -i 'NEEDED.*vsomeip' || { echo "FAIL: needs libvsomeip3 at link time" >&2; exit 1; }
	python3 $(CR)/dcsm/tools/abi.py check build/target/bcs-cluster-guide $(CR)/dcsm/abi/libvsomeip3.so.3.symbols
	@echo "build/target/bcs-cluster-guide $(VERSION)"

clean:
	rm -rf build/host build/target build/gen
