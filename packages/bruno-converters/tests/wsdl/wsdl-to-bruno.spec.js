import { describe, it, expect } from '@jest/globals';
import wsdlToBruno from '../../src/wsdl/wsdl-to-bruno.js';
import parseXML from '../../src/wsdl/parse-xml.js';

const wsdlWithTypes = (typesBody, { partElement = 'tns:SignRequest' } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<wsdl:definitions name="SignService"
  targetNamespace="http://example.com/sign"
  xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/"
  xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
  xmlns:xsd="http://www.w3.org/2001/XMLSchema"
  xmlns:tns="http://example.com/sign">
  <wsdl:types>
    ${typesBody}
  </wsdl:types>
  <wsdl:message name="SignRequestMessage">
    <wsdl:part name="parameters" element="${partElement}"/>
  </wsdl:message>
  <wsdl:portType name="SignPortType">
    <wsdl:operation name="Sign">
      <wsdl:input message="tns:SignRequestMessage"/>
    </wsdl:operation>
  </wsdl:portType>
  <wsdl:binding name="SignBinding" type="tns:SignPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <wsdl:operation name="Sign">
      <wsdl:input>
        <soap:body use="literal"/>
      </wsdl:input>
    </wsdl:operation>
  </wsdl:binding>
  <wsdl:service name="SignService">
    <wsdl:port name="SignPort" binding="tns:SignBinding">
      <soap:address location="http://example.com/sign"/>
    </wsdl:port>
  </wsdl:service>
</wsdl:definitions>`;

const wsdlWithSchema = (schemaBody, schemaAttributes = '') => wsdlWithTypes(`
    <xsd:schema targetNamespace="http://example.com/sign" ${schemaAttributes}>
      ${schemaBody}
    </xsd:schema>
`);

const requestBodyOf = (collection) => collection.items[0].items[0].request.body.xml;

const generateRequestBody = async (schemaBody, schemaAttributes) => {
  return requestBodyOf(await wsdlToBruno(wsdlWithSchema(schemaBody, schemaAttributes)));
};

const SOAP_ENVELOPE_OPEN = '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"';

describe('wsdl-to-bruno', () => {
  it('should throw error for non-string input', async () => {
    await expect(wsdlToBruno({})).rejects.toThrow('WSDL content must be a string');
  });

  it('should throw error for empty string input', async () => {
    await expect(wsdlToBruno('')).rejects.toThrow('Import WSDL collection failed');
  });

  it('should throw error for invalid XML', async () => {
    await expect(wsdlToBruno('<invalid>xml</invalid>')).rejects.toThrow('Import WSDL collection failed');
  });

  describe('element namespaces', () => {
    it('qualifies the root element with the WSDL prefix and declares it on the envelope', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest" type="xsd:string"/>
      `);

      expect(body).toBe(
        `${SOAP_ENVELOPE_OPEN} xmlns:tns="http://example.com/sign"><soap:Body>`
        + '<tns:SignRequest>string</tns:SignRequest>'
        + '</soap:Body></soap:Envelope>'
      );
    });

    it('leaves local elements unqualified when the schema does not set elementFormDefault', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:element name="name" type="xsd:string"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain('<tns:SignRequest><name>string</name></tns:SignRequest>');
    });

    it('qualifies local elements when the schema sets elementFormDefault to qualified', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:element name="name" type="xsd:string"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `, 'elementFormDefault="qualified"');

      expect(body).toContain('<tns:SignRequest><tns:name>string</tns:name></tns:SignRequest>');
    });

    it('lets a form attribute on a local element override elementFormDefault', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:element name="name" type="xsd:string" form="qualified"/>
              <xsd:element name="note" type="xsd:string" form="unqualified"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain('<tns:SignRequest><tns:name>string</tns:name><note>string</note></tns:SignRequest>');
    });

    it('qualifies local elements of a named complex type by the form of the schema that declares the type', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest" type="tns:SignRequestType"/>
        <xsd:complexType name="SignRequestType">
          <xsd:sequence>
            <xsd:element name="name" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
      `, 'elementFormDefault="qualified"');

      expect(body).toContain('<tns:SignRequest><tns:name>string</tns:name></tns:SignRequest>');
    });

    it('reuses a prefix declared on a schema element for elements referenced from that namespace', async () => {
      const collection = await wsdlToBruno(wsdlWithTypes(`
        <xsd:schema targetNamespace="http://example.com/sign" xmlns:c="http://example.com/common">
          <xsd:import namespace="http://example.com/common"/>
          <xsd:element name="SignRequest">
            <xsd:complexType>
              <xsd:sequence>
                <xsd:element ref="c:Party"/>
              </xsd:sequence>
            </xsd:complexType>
          </xsd:element>
        </xsd:schema>
        <xsd:schema targetNamespace="http://example.com/common">
          <xsd:element name="Party" type="xsd:string"/>
        </xsd:schema>
      `));

      expect(requestBodyOf(collection)).toBe(
        `${SOAP_ENVELOPE_OPEN} xmlns:tns="http://example.com/sign" xmlns:c="http://example.com/common"><soap:Body>`
        + '<tns:SignRequest><c:Party>string</c:Party></tns:SignRequest>'
        + '</soap:Body></soap:Envelope>'
      );
    });

    it('generates a prefix for a namespace that no document binds to a prefix', async () => {
      const collection = await wsdlToBruno(wsdlWithTypes(`
        <xsd:schema targetNamespace="http://example.com/sign" xmlns="http://example.com/common">
          <xsd:import namespace="http://example.com/common"/>
          <xsd:element name="SignRequest">
            <xsd:complexType>
              <xsd:sequence>
                <xsd:element ref="Party"/>
              </xsd:sequence>
            </xsd:complexType>
          </xsd:element>
        </xsd:schema>
        <xsd:schema targetNamespace="http://example.com/common">
          <xsd:element name="Party" type="xsd:string"/>
        </xsd:schema>
      `));

      expect(requestBodyOf(collection)).toBe(
        `${SOAP_ENVELOPE_OPEN} xmlns:tns="http://example.com/sign" xmlns:ns1="http://example.com/common"><soap:Body>`
        + '<tns:SignRequest><ns1:Party>string</ns1:Party></tns:SignRequest>'
        + '</soap:Body></soap:Envelope>'
      );
    });

    it('generates a prefix when the declared one is already bound to another namespace in the body', async () => {
      const collection = await wsdlToBruno(wsdlWithTypes(`
        <xsd:schema targetNamespace="http://example.com/sign" xmlns:c="http://example.com/common">
          <xsd:import namespace="http://example.com/common"/>
          <xsd:element name="SignRequest">
            <xsd:complexType>
              <xsd:sequence>
                <xsd:element ref="c:Party"/>
              </xsd:sequence>
            </xsd:complexType>
          </xsd:element>
        </xsd:schema>
        <xsd:schema targetNamespace="http://example.com/common" xmlns:c="http://example.com/contact">
          <xsd:import namespace="http://example.com/contact"/>
          <xsd:element name="Party">
            <xsd:complexType>
              <xsd:sequence>
                <xsd:element ref="c:Email"/>
              </xsd:sequence>
            </xsd:complexType>
          </xsd:element>
        </xsd:schema>
        <xsd:schema targetNamespace="http://example.com/contact">
          <xsd:element name="Email" type="xsd:string"/>
        </xsd:schema>
      `));

      expect(requestBodyOf(collection)).toBe(
        `${SOAP_ENVELOPE_OPEN} xmlns:tns="http://example.com/sign" xmlns:c="http://example.com/common" xmlns:ns1="http://example.com/contact"><soap:Body>`
        + '<tns:SignRequest><c:Party><ns1:Email>string</ns1:Email></c:Party></tns:SignRequest>'
        + '</soap:Body></soap:Envelope>'
      );
    });

    it('escapes markup characters in a declared namespace so the body stays well-formed XML', async () => {
      const collection = await wsdlToBruno(wsdlWithTypes(`
        <xsd:schema targetNamespace="http://example.com/sign" xmlns:q="urn:query?a=1&amp;b=&quot;2&quot;&lt;">
          <xsd:import namespace="urn:query?a=1&amp;b=&quot;2&quot;&lt;"/>
          <xsd:element name="SignRequest">
            <xsd:complexType>
              <xsd:sequence>
                <xsd:element ref="q:Party"/>
              </xsd:sequence>
            </xsd:complexType>
          </xsd:element>
        </xsd:schema>
        <xsd:schema targetNamespace="urn:query?a=1&amp;b=&quot;2&quot;&lt;">
          <xsd:element name="Party" type="xsd:string"/>
        </xsd:schema>
      `));
      const body = requestBodyOf(collection);

      expect(body).toContain(' xmlns:q="urn:query?a=1&amp;b=&quot;2&quot;&lt;"><soap:Body>');
      await expect(parseXML(body)).resolves.toBeDefined();
    });

    it('emits bare elements and no extra declarations when the schema has no target namespace', async () => {
      const collection = await wsdlToBruno(wsdlWithTypes(`
        <xsd:schema>
          <xsd:element name="SignRequest" type="xsd:string"/>
        </xsd:schema>
      `, { partElement: 'SignRequest' }));

      expect(requestBodyOf(collection)).toBe(
        `${SOAP_ENVELOPE_OPEN}><soap:Body><SignRequest>string</SignRequest></soap:Body></soap:Envelope>`
      );
    });
  });

  describe('choice content models', () => {
    it('counts a sequence branch of a choice as a single alternative', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:choice>
              <xsd:sequence>
                <xsd:element name="swedishId" type="xsd:string"/>
                <xsd:element name="name" type="xsd:string"/>
              </xsd:sequence>
              <xsd:element name="foreignId" type="xsd:string"/>
            </xsd:choice>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain('<!--You have a CHOICE of the next 2 items at this level-->');
      expect(body).toContain('<swedishId>string</swedishId><name>string</name><foreignId>string</foreignId>');
    });

    it('emits a separate comment for each of two sibling choices', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:choice>
                <xsd:element name="swedishId" type="xsd:string"/>
                <xsd:element name="foreignId" type="xsd:string"/>
              </xsd:choice>
              <xsd:choice>
                <xsd:element name="email" type="xsd:string"/>
                <xsd:element name="phone" type="xsd:string"/>
                <xsd:element name="postalAddress" type="xsd:string"/>
              </xsd:choice>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain(
        '<!--You have a CHOICE of the next 2 items at this level--><swedishId>string</swedishId><foreignId>string</foreignId>'
        + '<!--You have a CHOICE of the next 3 items at this level--><email>string</email>'
      );
    });

    it('adds the alternatives of a choice nested in a choice to the enclosing one', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:choice>
              <xsd:choice>
                <xsd:element name="swedishId" type="xsd:string"/>
                <xsd:element name="foreignId" type="xsd:string"/>
              </xsd:choice>
              <xsd:element name="passportId" type="xsd:string"/>
            </xsd:choice>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain('<!--You have a CHOICE of the next 3 items at this level-->');
    });

    it('comments both levels when a choice sits in a sequence branch of another choice', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:choice>
              <xsd:sequence>
                <xsd:element name="swedishId" type="xsd:string"/>
                <xsd:choice>
                  <xsd:element name="email" type="xsd:string"/>
                  <xsd:element name="phone" type="xsd:string"/>
                </xsd:choice>
              </xsd:sequence>
              <xsd:element name="foreignId" type="xsd:string"/>
            </xsd:choice>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain(
        '<!--You have a CHOICE of the next 2 items at this level--><swedishId>string</swedishId>'
        + '<!--You have a CHOICE of the next 2 items at this level--><email>string</email><phone>string</phone>'
        + '<foreignId>string</foreignId>'
      );
    });
  });

  describe('xsd:any elements', () => {
    it('counts an xsd:any branch of a choice as an alternative', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:choice>
              <xsd:any namespace="##other" processContents="lax"/>
              <xsd:element name="signerExtension" type="xsd:string"/>
            </xsd:choice>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain(
        '<!--You have a CHOICE of the next 2 items at this level-->'
        + '<!--You may enter ANY elements at this point-->'
        + '<signerExtension>string</signerExtension>'
      );
    });

    it('counts an xsd:any that carries no attributes', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:choice>
              <xsd:any/>
              <xsd:element name="signerExtension" type="xsd:string"/>
            </xsd:choice>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain(
        '<!--You have a CHOICE of the next 2 items at this level-->'
        + '<!--You may enter ANY elements at this point-->'
        + '<signerExtension>string</signerExtension>'
      );
    });

    it('marks an xsd:any inside a sequence without a choice comment', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:element name="timestamp" type="xsd:dateTime"/>
              <xsd:any namespace="##other" processContents="lax"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain(
        '<timestamp>2024-01-01T00:00:00Z</timestamp><!--You may enter ANY elements at this point-->'
      );
      expect(body).not.toContain('CHOICE');
    });

    it('keeps an xsd:any at its position between two elements', async () => {
      const body = await generateRequestBody(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:element name="timestamp" type="xsd:dateTime"/>
              <xsd:any namespace="##other" processContents="lax"/>
              <xsd:element name="subject" type="xsd:string"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain(
        '<timestamp>2024-01-01T00:00:00Z</timestamp>'
        + '<!--You may enter ANY elements at this point-->'
        + '<subject>string</subject>'
      );
    });
  });

  describe('named model groups', () => {
    it('expands an xsd:group reference into the elements it declares', async () => {
      const body = await generateRequestBody(`
        <xsd:group name="identity">
          <xsd:sequence>
            <xsd:element name="swedishId" type="xsd:string"/>
            <xsd:element name="name" type="xsd:string"/>
          </xsd:sequence>
        </xsd:group>
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:group ref="tns:identity"/>
              <xsd:element name="signedAt" type="xsd:dateTime"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain(
        '<swedishId>string</swedishId><name>string</name><signedAt>2024-01-01T00:00:00Z</signedAt>'
      );
    });

    it('expands a group at its position between two elements', async () => {
      const body = await generateRequestBody(`
        <xsd:group name="identity">
          <xsd:sequence>
            <xsd:element name="swedishId" type="xsd:string"/>
          </xsd:sequence>
        </xsd:group>
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:element name="before" type="xsd:string"/>
              <xsd:group ref="tns:identity"/>
              <xsd:element name="after" type="xsd:string"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain('<before>string</before><swedishId>string</swedishId><after>string</after>');
    });

    it('counts an xsd:group branch of a choice as a single alternative', async () => {
      const body = await generateRequestBody(`
        <xsd:group name="identity">
          <xsd:sequence>
            <xsd:element name="swedishId" type="xsd:string"/>
            <xsd:element name="name" type="xsd:string"/>
          </xsd:sequence>
        </xsd:group>
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:choice>
              <xsd:group ref="tns:identity"/>
              <xsd:element name="foreignId" type="xsd:string"/>
            </xsd:choice>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain(
        '<!--You have a CHOICE of the next 2 items at this level-->'
        + '<swedishId>string</swedishId><name>string</name><foreignId>string</foreignId>'
      );
    });

    it('leaves out a group referenced with maxOccurs of zero', async () => {
      const body = await generateRequestBody(`
        <xsd:group name="identity">
          <xsd:sequence>
            <xsd:element name="swedishId" type="xsd:string"/>
          </xsd:sequence>
        </xsd:group>
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:choice>
              <xsd:group ref="tns:identity" minOccurs="0" maxOccurs="0"/>
              <xsd:element name="foreignId" type="xsd:string"/>
              <xsd:element name="passportId" type="xsd:string"/>
            </xsd:choice>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).not.toContain('swedishId');
      expect(body).toContain(
        '<!--You have a CHOICE of the next 2 items at this level-->'
        + '<foreignId>string</foreignId><passportId>string</passportId>'
      );
    });

    it('resolves an unprefixed group reference by name', async () => {
      const body = await generateRequestBody(`
        <xsd:group name="identity">
          <xsd:sequence>
            <xsd:element name="swedishId" type="xsd:string"/>
          </xsd:sequence>
        </xsd:group>
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:group ref="identity"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain('<tns:SignRequest><swedishId>string</swedishId></tns:SignRequest>');
    });

    it('places the elements of a group from another namespace in the namespace that declares the group', async () => {
      const collection = await wsdlToBruno(wsdlWithTypes(`
        <xsd:schema targetNamespace="http://example.com/sign" xmlns:c="http://example.com/common">
          <xsd:import namespace="http://example.com/common"/>
          <xsd:element name="SignRequest">
            <xsd:complexType>
              <xsd:sequence>
                <xsd:group ref="c:identity"/>
                <xsd:element name="signedAt" type="xsd:dateTime" form="qualified"/>
              </xsd:sequence>
            </xsd:complexType>
          </xsd:element>
        </xsd:schema>
        <xsd:schema targetNamespace="http://example.com/common" elementFormDefault="qualified">
          <xsd:group name="identity">
            <xsd:sequence>
              <xsd:element name="swedishId" type="xsd:string"/>
            </xsd:sequence>
          </xsd:group>
        </xsd:schema>
      `));

      expect(requestBodyOf(collection)).toBe(
        `${SOAP_ENVELOPE_OPEN} xmlns:tns="http://example.com/sign" xmlns:c="http://example.com/common"><soap:Body>`
        + '<tns:SignRequest><c:swedishId>string</c:swedishId><tns:signedAt>2024-01-01T00:00:00Z</tns:signedAt></tns:SignRequest>'
        + '</soap:Body></soap:Envelope>'
      );
    });

    it('stops expanding a group that references itself', async () => {
      const body = await generateRequestBody(`
        <xsd:group name="node">
          <xsd:sequence>
            <xsd:element name="label" type="xsd:string"/>
            <xsd:group ref="tns:node"/>
          </xsd:sequence>
        </xsd:group>
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:group ref="tns:node"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);

      expect(body).toContain('<tns:SignRequest><label>string</label></tns:SignRequest>');
    });
  });

  describe('complex type inheritance', () => {
    it('extends a complex type via xs:complexContent/xs:extension', async () => {
      const body = await generateRequestBody(`
        <xsd:complexType name="BaseType">
          <xsd:sequence>
            <xsd:element name="baseField" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
        <xsd:complexType name="ExtendedType">
          <xsd:complexContent>
            <xsd:extension base="tns:BaseType">
              <xsd:sequence>
                <xsd:element name="extendedField" type="xsd:string"/>
              </xsd:sequence>
            </xsd:extension>
          </xsd:complexContent>
        </xsd:complexType>
        <xsd:element name="SignRequest" type="tns:ExtendedType"/>
      `);

      expect(body).toContain('<baseField>string</baseField><extendedField>string</extendedField>');
    });

    it('extends a complex type via xs:simpleContent/xs:extension', async () => {
      const body = await generateRequestBody(`
        <xsd:complexType name="StringType">
          <xsd:simpleContent>
            <xsd:extension base="xsd:string">
              <xsd:attribute name="lang" type="xsd:string"/>
            </xsd:extension>
          </xsd:simpleContent>
        </xsd:complexType>
        <xsd:element name="SignRequest" type="tns:StringType"/>
      `);

      expect(body).toContain('<tns:SignRequest lang="?">string</tns:SignRequest>');
    });
  });

  describe('SOAP version detection', () => {
    const wsdlWithSchema = (schemaBody, bindingTag, addressTag) => `<?xml version="1.0" encoding="UTF-8"?>
<wsdl:definitions name="SignService"
  targetNamespace="http://example.com/sign"
  xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/"
  xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
  xmlns:soap12="http://schemas.xmlsoap.org/wsdl/soap12/"
  xmlns:xsd="http://www.w3.org/2001/XMLSchema"
  xmlns:tns="http://example.com/sign">
  <wsdl:types>
    <xsd:schema targetNamespace="http://example.com/sign">
      ${schemaBody}
    </xsd:schema>
  </wsdl:types>
  <wsdl:message name="SignRequestMessage">
    <wsdl:part name="parameters" element="tns:SignRequest"/>
  </wsdl:message>
  <wsdl:portType name="SignPortType">
    <wsdl:operation name="Sign">
      <wsdl:input message="tns:SignRequestMessage"/>
    </wsdl:operation>
  </wsdl:portType>
  <wsdl:binding name="SignBinding" type="tns:SignPortType">
    <${bindingTag}:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <wsdl:operation name="Sign">
      <wsdl:input>
        <${bindingTag}:body use="literal"/>
      </wsdl:input>
    </wsdl:operation>
  </wsdl:binding>
  <wsdl:service name="SignService">
    <wsdl:port name="SignPort" binding="tns:SignBinding">
      <${addressTag}:address location="http://example.com/sign"/>
    </wsdl:port>
  </wsdl:service>
</wsdl:definitions>`;

    it('generates SOAP 1.1 headers for soap:binding', async () => {
      const wsdl = wsdlWithSchema('<xsd:element name="SignRequest"><xsd:complexType><xsd:sequence><xsd:element name="id" type="xsd:string"/></xsd:sequence></xsd:complexType></xsd:element>', 'soap', 'soap');
      const collection = await wsdlToBruno(wsdl);
      const headers = collection.items[0].items[0].request.headers;
      const contentType = headers.find((h) => h.name === 'Content-Type');
      const soapAction = headers.find((h) => h.name === 'SOAPAction');
      expect(contentType.value).toBe('text/xml; charset=utf-8');
      expect(soapAction).toBeDefined();
    });

    it('generates SOAP 1.2 headers for soap12:binding', async () => {
      const wsdl = wsdlWithSchema('<xsd:element name="SignRequest"><xsd:complexType><xsd:sequence><xsd:element name="id" type="xsd:string"/></xsd:sequence></xsd:complexType></xsd:element>', 'soap12', 'soap12');
      const collection = await wsdlToBruno(wsdl);
      const headers = collection.items[0].items[0].request.headers;
      const contentType = headers.find((h) => h.name === 'Content-Type');
      expect(contentType.value).toContain('application/soap+xml');
      expect(contentType.value).toContain('action=');
    });
  });

  describe('response examples', () => {
    const wsdlWithOutput = (schemaBody) => `<?xml version="1.0" encoding="UTF-8"?>
<wsdl:definitions name="SignService"
  targetNamespace="http://example.com/sign"
  xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/"
  xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
  xmlns:xsd="http://www.w3.org/2001/XMLSchema"
  xmlns:tns="http://example.com/sign">
  <wsdl:types>
    <xsd:schema targetNamespace="http://example.com/sign">
      ${schemaBody}
    </xsd:schema>
  </wsdl:types>
  <wsdl:message name="SignRequestMessage">
    <wsdl:part name="parameters" element="tns:SignRequest"/>
  </wsdl:message>
  <wsdl:message name="SignResponseMessage">
    <wsdl:part name="parameters" element="tns:SignResponse"/>
  </wsdl:message>
  <wsdl:portType name="SignPortType">
    <wsdl:operation name="Sign">
      <wsdl:input message="tns:SignRequestMessage"/>
      <wsdl:output message="tns:SignResponseMessage"/>
    </wsdl:operation>
  </wsdl:portType>
  <wsdl:binding name="SignBinding" type="tns:SignPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <wsdl:operation name="Sign">
      <wsdl:input>
        <soap:body use="literal"/>
      </wsdl:input>
      <wsdl:output>
        <soap:body use="literal"/>
      </wsdl:output>
    </wsdl:operation>
  </wsdl:binding>
  <wsdl:service name="SignService">
    <wsdl:port name="SignPort" binding="tns:SignBinding">
      <soap:address location="http://example.com/sign"/>
    </wsdl:port>
  </wsdl:service>
</wsdl:definitions>`;

    it('generates a response example when operation has output', async () => {
      const wsdl = wsdlWithOutput(`
        <xsd:element name="SignRequest">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:element name="id" type="xsd:string"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
        <xsd:element name="SignResponse">
          <xsd:complexType>
            <xsd:sequence>
              <xsd:element name="result" type="xsd:boolean"/>
              <xsd:element name="message" type="xsd:string"/>
            </xsd:sequence>
          </xsd:complexType>
        </xsd:element>
      `);
      const collection = await wsdlToBruno(wsdl);
      const request = collection.items[0].items[0];
      expect(request.examples).toBeDefined();
      expect(request.examples.length).toBe(1);
      const example = request.examples[0];
      expect(example.name).toBe('Example Response');
      expect(example.response.status).toBe(200);
      expect(example.response.statusText).toBe('OK');
      expect(example.response.body.content).toContain('<result>true</result>');
      expect(example.response.body.content).toContain('<message>string</message>');
    });

    it('does not generate response example when operation has no output', async () => {
      const wsdl = wsdlWithSchema('<xsd:element name="SignRequest"><xsd:complexType><xsd:sequence><xsd:element name="id" type="xsd:string"/></xsd:sequence></xsd:complexType></xsd:element>');
      const collection = await wsdlToBruno(wsdl);
      const request = collection.items[0].items[0];
      expect(request.examples).toBeUndefined();
    });
  });

  describe('soap headers', () => {
    const wsdlWithHeaders = ({ soapPrefix = 'soap', soapNs = 'http://schemas.xmlsoap.org/wsdl/soap/', inputHeader = '', outputHeader = '' } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<wsdl:definitions name="ItemService"
  targetNamespace="http://webservices.local/Test.asmx"
  xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/"
  xmlns:${soapPrefix}="${soapNs}"
  xmlns:xsd="http://www.w3.org/2001/XMLSchema"
  xmlns:tns="http://webservices.local/Test.asmx">
  <wsdl:types>
    <xsd:schema targetNamespace="http://webservices.local/Test.asmx" elementFormDefault="qualified">
      <xsd:element name="GetItemData">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="itemNumber" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>
      <xsd:element name="GetItemDataResponse">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="result" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>
      <xsd:element name="AuthHeader">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="UserName" type="xsd:string"/>
            <xsd:element name="Password" type="xsd:string"/>
          </xsd:sequence>
          <xsd:attribute name="CultureName" type="xsd:string"/>
        </xsd:complexType>
      </xsd:element>
    </xsd:schema>
  </wsdl:types>
  <wsdl:message name="GetItemDataIn"><wsdl:part name="parameters" element="tns:GetItemData"/></wsdl:message>
  <wsdl:message name="GetItemDataOut"><wsdl:part name="parameters" element="tns:GetItemDataResponse"/></wsdl:message>
  <wsdl:message name="GetItemDataAuthHeader"><wsdl:part name="AuthHeader" element="tns:AuthHeader"/></wsdl:message>
  <wsdl:portType name="TestSoap">
    <wsdl:operation name="GetItemData">
      <wsdl:input message="tns:GetItemDataIn"/>
      <wsdl:output message="tns:GetItemDataOut"/>
    </wsdl:operation>
  </wsdl:portType>
  <wsdl:binding name="TestSoap" type="tns:TestSoap">
    <${soapPrefix}:binding transport="http://schemas.xmlsoap.org/soap/http"/>
    <wsdl:operation name="GetItemData">
      <wsdl:input>
        <${soapPrefix}:body use="literal"/>
        ${inputHeader}
      </wsdl:input>
      <wsdl:output>
        <${soapPrefix}:body use="literal"/>
        ${outputHeader}
      </wsdl:output>
    </wsdl:operation>
  </wsdl:binding>
  <wsdl:service name="Test">
    <wsdl:port name="TestSoap" binding="tns:TestSoap">
      <${soapPrefix}:address location="http://webservices.local/Test.asmx"/>
    </wsdl:port>
  </wsdl:service>
</wsdl:definitions>`;

    const requestOf = async (wsdl) => (await wsdlToBruno(wsdl)).items[0].items[0];

    it('renders the soap:header of the input in the request envelope', async () => {
      const request = await requestOf(wsdlWithHeaders({
        inputHeader: '<soap:header message="tns:GetItemDataAuthHeader" part="AuthHeader" use="literal"/>'
      }));

      expect(request.request.body.xml).toBe(
        '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tns="http://webservices.local/Test.asmx">'
        + '<soap:Header><tns:AuthHeader CultureName="?"><tns:UserName>string</tns:UserName><tns:Password>string</tns:Password></tns:AuthHeader></soap:Header>'
        + '<soap:Body><tns:GetItemData><tns:itemNumber>string</tns:itemNumber></tns:GetItemData></soap:Body>'
        + '</soap:Envelope>'
      );
    });

    it('renders the soap:header of the output in the response example only', async () => {
      const request = await requestOf(wsdlWithHeaders({
        outputHeader: '<soap:header message="tns:GetItemDataAuthHeader" part="AuthHeader" use="literal"/>'
      }));

      expect(request.request.body.xml).not.toContain('soap:Header');
      const responseXml = request.examples[0].response.body.content;
      expect(responseXml).toContain('<soap:Header><tns:AuthHeader');
      expect(responseXml).toContain('</soap:Header><soap:Body><tns:GetItemDataResponse>');
    });

    it('renders soap12:header in a SOAP 1.2 envelope', async () => {
      const request = await requestOf(wsdlWithHeaders({
        soapPrefix: 'soap12',
        soapNs: 'http://schemas.xmlsoap.org/wsdl/soap12/',
        inputHeader: '<soap12:header message="tns:GetItemDataAuthHeader" part="AuthHeader" use="literal"/>'
      }));

      expect(request.request.body.xml).toContain('xmlns:soap="http://www.w3.org/2003/05/soap-envelope"');
      expect(request.request.body.xml).toContain('<soap:Header><tns:AuthHeader');
    });

    it('omits soap:Header when the binding declares no header', async () => {
      const request = await requestOf(wsdlWithHeaders());

      expect(request.request.body.xml).not.toContain('soap:Header');
    });

    it('skips a soap:header whose message or part cannot be found', async () => {
      const request = await requestOf(wsdlWithHeaders({
        inputHeader: '<soap:header message="tns:Missing" part="AuthHeader" use="literal"/>'
          + '<soap:header message="tns:GetItemDataAuthHeader" part="Missing" use="literal"/>'
      }));

      expect(request.request.body.xml).not.toContain('soap:Header');
    });

    it('renders every soap:header of the binding in declaration order', async () => {
      const request = await requestOf(wsdlWithHeaders({
        inputHeader: '<soap:header message="tns:GetItemDataAuthHeader" part="AuthHeader" use="literal"/>'
          + '<soap:header message="tns:GetItemDataIn" part="parameters" use="literal"/>'
      }));

      const xml = request.request.body.xml;
      expect(xml.indexOf('<tns:AuthHeader')).toBeLessThan(xml.indexOf('<tns:GetItemData>'));
      expect(xml.match(/<tns:GetItemData>/g)).toHaveLength(2);
    });
  });
});
