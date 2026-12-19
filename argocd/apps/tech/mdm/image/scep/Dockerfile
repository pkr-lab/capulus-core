FROM golang:1.27-alpine3.24@sha256:73ccbb50bd7aee45389a12248d61e76f144a841429551fd6208201b535b09868 AS build

ENV CGO_ENABLED=0 GOFLAGS=-trimpath

RUN go install github.com/micromdm/scep/v2/cmd/scepserver@v2.3.0

FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e

COPY --from=build /go/bin/scepserver /usr/bin/scepserver

USER 65532:65532

EXPOSE 8080

VOLUME ["/depot"]

ENTRYPOINT ["/usr/bin/scepserver"]
